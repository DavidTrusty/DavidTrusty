// TEST-ONLY: gesture recognition accuracy on a corpus of SYNTHETIC imperfect pen gestures drawn
// over real Khmer page layouts (text models of the test PDFs). Every gesture has a known intended
// target (lines, or a part of one line). The strokes are generated, not recorded from a person:
// the numbers compare two recogniser versions objectively; they are not a measurement of how a
// real hand writes.
//   node tests/gesture-corpus.mjs                     current recogniser
//   node tests/gesture-corpus.mjs --baseline          v1.6 recogniser (tests/baseline/gestures-v1.6.js)
//   node tests/gesture-corpus.mjs --json out.json --fails circle-incomplete
import fs from 'node:fs';
import path from 'node:path';
import { buildTextModel } from '../public/assets/js/textmodel.js';

const here = path.dirname(new URL(import.meta.url).pathname);
const args = process.argv.slice(2);
const baseline = args.includes('--baseline');
const G = await import(baseline ? './baseline/gestures-v1.6.js' : '../public/assets/js/gestures.js');
const vendor = path.join(here, '../public/assets/vendor/pdfjs');
const asModule = (f) => 'data:text/javascript;base64,' + fs.readFileSync(path.join(vendor, f)).toString('base64');
globalThis.pdfjsWorker = await import(asModule('pdf.worker.min.js'));
const pdfjs = await import(asModule('pdf.min.js'));

async function models(file) {
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(file)), isEvalSupported: false, useSystemFonts: false, disableFontFace: true, verbosity: 0 }).promise;
  const out = [];
  for (let i = 0; i < pdf.numPages; i++) {
    const pg = await pdf.getPage(i + 1);
    const vp = pg.getViewport({ scale: 1 });
    const m = buildTextModel(await pg.getTextContent(), vp, pdfjs.Util.transform);
    if (m.reliable) out.push({ m, W: vp.width, H: vp.height, name: path.basename(file) + ' p' + (i + 1) });
  }
  return out;
}
const pages = [...await models(path.join(here, 'fixtures/outline/guideline.pdf')), ...await models(path.join(here, 'fixtures/heldout/prakas.pdf')), ...await models(path.join(here, 'fixtures/outline/report.pdf'))];

// ---------------------------------------------------------------- seeded randomness
let seed = 20261201;
const rnd = () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const U = (a, b) => a + (b - a) * rnd();
const I = (a, b) => Math.floor(U(a, b + 1));
const N = (s) => { let u = 0; for (let i = 0; i < 4; i++) u += rnd(); return (u - 2) * s * 1.73; };
const pick = (a) => a[Math.floor(rnd() * a.length)];
const jitter = (pts, s = 0.5) => pts.map((p) => ({ x: p.x + N(s), y: p.y + N(s) }));

// ---------------------------------------------------------------- page helpers
/** Body paragraphs: runs of ≥2 long lines. */
function bodyParas(pg) {
  const out = [];
  for (const p of pg.m.paras) {
    const ls = p.lines.map((l) => l.index).filter((i) => pg.m.lines[i]);
    const wide = ls.filter((i) => pg.m.lines[i].x1 - pg.m.lines[i].x0 > pg.W * 0.45);
    if (ls.length >= 2 && wide.length >= ls.length - 1 && !pg.m.lines[ls[0]].cols) out.push(ls);
    else if (ls.length >= 2 && wide.length >= ls.length - 1 && pg.m.lines[ls[0]].cols <= 1) out.push(ls);
  }
  return out;
}
const boxOf = (pg, idx) => idx.reduce((b, i) => { const l = pg.m.lines[i]; return { x0: Math.min(b.x0, l.x0), y0: Math.min(b.y0, l.y0), x1: Math.max(b.x1, l.x1), y1: Math.max(b.y1, l.y1) }; }, { x0: 1e9, y0: 1e9, x1: -1e9, y1: -1e9 });
const lineH = (pg, i) => pg.m.lines[i].y1 - pg.m.lines[i].y0;
/** Gap to the neighbouring lines (how much room a careless circle has). */
function room(pg, idx) {
  const b = boxOf(pg, idx);
  let up = 30, down = 30;
  pg.m.lines.forEach((l, i) => { if (idx.includes(i)) return; if (l.x1 < b.x0 || l.x0 > b.x1) return; if (l.y1 <= b.y0 + 1) up = Math.min(up, b.y0 - l.y1); if (l.y0 >= b.y1 - 1) down = Math.min(down, l.y0 - b.y1); });
  return { up: Math.max(0, up), down: Math.max(0, down) };
}

// ---------------------------------------------------------------- shape generators (PDF points)
/** Closed-ish loop around a box. sweep: fraction of a full turn; wobble: radius irregularity. */
function loop(b, { sweep = 1.04, wobble = 0.03, n = 70, mx = 8, myUp = 4, myDown = 4, exp = 3 } = {}) {
  const cx = (b.x0 + b.x1) / 2, cy = (b.y0 - myUp + b.y1 + myDown) / 2;
  const rx = (b.x1 - b.x0) / 2 + mx, ry = (b.y1 + myDown - (b.y0 - myUp)) / 2;
  const a0 = U(0, Math.PI * 2), dir = rnd() < 0.5 ? 1 : -1, ph = U(0, 6.28), k = I(2, 4);
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const a = a0 + dir * sweep * 2 * Math.PI * i / n;
    const c = Math.cos(a), s = Math.sin(a);
    const r = (1 + wobble * Math.sin(k * a + ph)) * (1 + N(wobble * 0.3));
    // superellipse: people draw a rounded box around a block of text, not a thin ellipse
    pts.push({ x: cx + rx * r * Math.sign(c) * Math.pow(Math.abs(c), 2 / exp), y: cy + ry * r * Math.sign(s) * Math.pow(Math.abs(s), 2 / exp) });
  }
  return pts;
}
function hstroke(x0, x1, y, { slant = 0, bow = 0, wave = 0, n = 0 } = {}) {
  const len = x1 - x0, cnt = n || Math.max(8, Math.round(len / 5));
  const pts = [];
  const rev = rnd() < 0.15;
  for (let i = 0; i <= cnt; i++) {
    const t = i / cnt, x = x0 + len * t;
    pts.push({ x, y: y + Math.tan(slant) * (x - (x0 + x1) / 2) + bow * (1 - Math.pow(2 * t - 1, 2)) + wave * Math.sin(t * len / 14) });
  }
  return rev ? pts.reverse() : pts;
}
function vstroke(x, y0, y1, { slant = 0, bow = 0, ticks = 0, tickLen = 10, side = 1 } = {}) {
  const len = y1 - y0, cnt = Math.max(8, Math.round(len / 5));
  const pts = [];
  if (ticks) for (let i = 0; i <= 4; i++) pts.push({ x: x + side * tickLen * (1 - i / 4), y: y0 });
  for (let i = 0; i <= cnt; i++) { const t = i / cnt; pts.push({ x: x + Math.tan(slant) * (t - 0.5) * len - side * bow * (1 - Math.pow(2 * t - 1, 2)), y: y0 + len * t }); }
  if (ticks) for (let i = 1; i <= 4; i++) pts.push({ x: x + side * tickLen * (i / 4), y: y1 });
  return rnd() < 0.2 ? pts.reverse() : pts;
}
const sub = (pts, a, b) => pts.slice(Math.floor(a * (pts.length - 1)), Math.ceil(b * (pts.length - 1)) + 1);

// ---------------------------------------------------------------- the corpus
const corpus = [];
const add = (cat, pg, strokes, truth, expect) => corpus.push({ cat, pg, strokes, truth, expect });
const consecutive = (pg, nMin, nMax, withinPara = true) => {
  for (let tries = 0; tries < 40; tries++) {
    const ps = bodyParas(pg);
    if (!ps.length) return null;
    if (withinPara) { const p = pick(ps); const n = Math.min(p.length, I(nMin, nMax)); if (n < nMin) continue; const s = I(0, p.length - n); return p.slice(s, s + n); }
    const k = I(0, ps.length - 1); const all = ps.slice(k, k + I(2, 3)).flat();
    // paragraphs must be adjacent on the page
    const ok = all.every((v, i) => i === 0 || v === all[i - 1] + 1);
    if (ok && all.length >= nMin && all.length <= nMax) return all;
  }
  return null;
};
const circleMargins = (pg, idx) => { const r = room(pg, idx), h = lineH(pg, idx[0]); return { myUp: Math.min(h * 0.45, Math.max(1.5, r.up * U(0.3, 0.9))), myDown: Math.min(h * 0.45, Math.max(1.5, r.down * U(0.3, 0.9))), mx: U(4, 14) }; };
for (const pg of pages) {
  const PER = 14;
  for (let k = 0; k < PER; k++) {
    let idx;
    // circles
    if ((idx = consecutive(pg, 1, 4))) add('circle-clean', pg, [jitter(loop(boxOf(pg, idx), { ...circleMargins(pg, idx) }))], { lines: idx }, 'circle');
    if ((idx = consecutive(pg, 1, 4))) add('circle-incomplete', pg, [jitter(loop(boxOf(pg, idx), { ...circleMargins(pg, idx), sweep: U(0.62, 0.86) }))], { lines: idx }, 'circle');
    if ((idx = consecutive(pg, 1, 4))) add('circle-irregular', pg, [jitter(loop(boxOf(pg, idx), { ...circleMargins(pg, idx), sweep: U(1.05, 1.28), wobble: U(0.05, 0.1), exp: U(2, 4) }), 0.9)], { lines: idx }, 'circle');
    if ((idx = consecutive(pg, 1, 4))) add('circle-fast', pg, [jitter(loop(boxOf(pg, idx), { ...circleMargins(pg, idx), n: I(11, 20), sweep: U(0.9, 1.12), wobble: 0.06 }), 1.2)], { lines: idx }, 'circle');
    if ((idx = consecutive(pg, 5, 14, false))) add('circle-large-multi-paragraph', pg, [jitter(loop(boxOf(pg, idx), { ...circleMargins(pg, idx), n: 140, sweep: U(0.95, 1.1), wobble: 0.03, exp: U(3, 5) }))], { lines: idx }, 'circle');
    if ((idx = consecutive(pg, 1, 5))) {
      const full = jitter(loop(boxOf(pg, idx), { ...circleMargins(pg, idx), n: 90, sweep: 1 }));
      const parts = I(2, 4), cuts = [];
      for (let i = 0; i < parts; i++) { const a = i / parts + U(0.0, 0.03), b = (i + 1) / parts - U(-0.02, 0.05); let s = sub(full, a, Math.min(1, b)); if (rnd() < 0.5) s = s.slice().reverse(); cuts.push(s); }
      add('circle-multi-stroke', pg, cuts, { lines: idx }, 'circle');
    }
    if ((idx = consecutive(pg, 1, 1))) {
      const l = pg.m.lines[idx[0]], w = l.x1 - l.x0, f0 = U(0.05, 0.5), f1 = Math.min(0.97, f0 + U(0.22, 0.45));
      const b = { x0: l.x0 + w * f0, x1: l.x0 + w * f1, y0: l.y0, y1: l.y1 };
      add('circle-part-of-line', pg, [jitter(loop(b, { ...circleMargins(pg, idx), mx: U(1, 4), n: 40, exp: 2.4 }))], { lines: idx, part: [b.x0, b.x1] }, 'circle');
    }
    // underlines
    if ((idx = consecutive(pg, 1, 1))) {
      const l = pg.m.lines[idx[0]], w = l.x1 - l.x0, f0 = U(0.05, 0.6), f1 = Math.min(0.98, f0 + U(0.15, 0.35));
      add('underline-short', pg, [jitter(hstroke(l.x0 + w * f0, l.x0 + w * f1, l.y1 + U(0, lineH(pg, idx[0]) * 0.3)))], { lines: idx, part: [l.x0 + w * f0, l.x0 + w * f1] }, 'underline');
    }
    if ((idx = consecutive(pg, 1, 1))) { const l = pg.m.lines[idx[0]]; add('underline-long', pg, [jitter(hstroke(l.x0 - U(0, 6), l.x1 + U(0, 6), l.y1 + U(0, lineH(pg, idx[0]) * 0.3)))], { lines: idx }, 'underline'); }
    if ((idx = consecutive(pg, 1, 1))) {
      const l = pg.m.lines[idx[0]], w = l.x1 - l.x0, len = Math.min(w * 0.9, U(90, 230)), s = l.x0 + U(0, w - len), ang = U(3, 8) * (rnd() < 0.5 ? -1 : 1) * Math.PI / 180;
      add('underline-slanted', pg, [jitter(hstroke(s, s + len, l.y1 + lineH(pg, idx[0]) * 0.12, { slant: ang }))], { lines: idx, part: [s, s + len] }, 'underline');
    }
    if ((idx = consecutive(pg, 1, 1))) {
      const l = pg.m.lines[idx[0]];
      add('underline-curved', pg, [jitter(hstroke(l.x0 + U(0, 20), l.x1 - U(0, 20), l.y1 + lineH(pg, idx[0]) * 0.15, { bow: U(3, 8) * (rnd() < 0.7 ? 1 : -0.6), wave: rnd() < 0.4 ? U(1, 2.5) : 0 }))], { lines: idx }, 'underline');
    }
    if ((idx = consecutive(pg, 2, 4))) add('underline-multiple', pg, idx.map((i) => { const l = pg.m.lines[i]; return jitter(hstroke(l.x0 + U(-4, 10), l.x1 + U(-25, 4), l.y1 + U(0, lineH(pg, i) * 0.3), { slant: U(-1, 1) * Math.PI / 180 })); }), { lines: idx }, 'underline');
    // vertical lines and brackets
    const ps = bodyParas(pg);
    if (ps.length) {
      const p = pick(ps), b = boxOf(pg, p), right = rnd() < 0.3;
      add('vertical-beside-paragraph', pg, [jitter(vstroke(right ? b.x1 + U(5, 14) : b.x0 - U(5, 14), b.y0 + U(-3, 3), b.y1 + U(-3, 3), { slant: U(-3, 3) * Math.PI / 180 }))], { lines: p }, 'vertical');
      const p2 = pick(ps), b2 = boxOf(pg, p2), kind = pick(['[', '(', '[']);
      add('bracket-beside-paragraph', pg, [jitter(vstroke(b2.x0 - U(8, 16), b2.y0 + U(-2, 2), b2.y1 + U(-2, 2), kind === '[' ? { ticks: 1, tickLen: U(7, 14), side: 1 } : { bow: U(5, 11), side: 1 }))], { lines: p2 }, 'vertical');
    }
    if ((idx = consecutive(pg, 5, 14, false))) {
      const b = boxOf(pg, idx), kind = pick(['[', '(', '|']);
      add('bracket-multi-paragraph', pg, [jitter(vstroke(b.x0 - U(8, 16), b.y0 + U(-2, 2), b.y1 + U(-2, 2), kind === '[' ? { ticks: 1, tickLen: U(8, 14), side: 1 } : kind === '(' ? { bow: U(6, 12), side: 1 } : { slant: U(-2, 2) * Math.PI / 180 }))], { lines: idx }, 'vertical');
    }
  }
}

// ---------------------------------------------------------------- scoring
const rows = {};
const failsOf = args.includes('--fails') ? args[args.indexOf('--fails') + 1] : '';
let msTotal = 0;
for (const c of corpus) {
  const t0 = performance.now();
  const group = G.classifyGroup(c.strokes);
  const sel = group.gesture === 'none' ? { lines: [], rects: [] } : G.selectFromGesture(c.pg.m, group, c.pg.W, c.pg.H);
  msTotal += performance.now() - t0;
  const got = new Set(sel.lines), want = new Set(c.truth.lines);
  const inter = [...got].filter((x) => want.has(x)).length;
  let exact = inter === want.size && got.size === want.size;
  if (exact && c.truth.part) {
    const r = sel.rects[0];
    const [a, b] = c.truth.part;
    // A part of a line: the selection must cover most of what was marked and may only go beyond it
    // by about a word on each side (selections are completed to whole Khmer words on purpose).
    const ov = r ? Math.max(0, Math.min(r.x1, b) - Math.max(r.x0, a)) : 0;
    const excess = r ? (r.x1 - r.x0) - ov : 0;
    exact = !!r && ov / (b - a) >= 0.6 && excess <= Math.max(30, (b - a) * 0.4);
  }
  const r = rows[c.cat] = rows[c.cat] || { n: 0, exact: 0, type: 0, jacc: 0, extra: 0, missed: 0, none: 0, unsure: 0, unsureWrong: 0, sureWrong: 0 };
  r.n++; if (exact) r.exact++;
  if (group.gesture === c.expect) r.type++;
  if (!got.size) r.none++;
  r.jacc += (got.size || want.size) ? inter / (got.size + want.size - inter) : 1;
  r.extra += [...got].filter((x) => !want.has(x)).length ? 1 : 0;
  r.missed += inter < want.size ? 1 : 0;
  // v1.7: the recogniser may flag a selection as uncertain (the app then asks before sending)
  const unsure = sel.confidence !== undefined && sel.confidence < 0.6;
  if (unsure) { r.unsure++; if (!exact) r.unsureWrong++; } else if (!exact) r.sureWrong++;
  if (!exact && failsOf === c.cat && c.truth.part && sel.rects[0]) console.log(`    part want ${c.truth.part.map((v) => v.toFixed(0))} got ${sel.rects[0].x0.toFixed(0)},${sel.rects[0].x1.toFixed(0)} text «${sel.text.slice(0, 40)}»`);
  if (!exact && failsOf === c.cat) console.log(`  ${c.cat} ${c.pg.name}: want [${[...want]}] got [${[...got]}] gesture ${group.gesture} conf ${sel.confidence}`);
}
const pct = (a, b) => (100 * a / (b || 1)).toFixed(1) + '%';
const out = [];
let T = { n: 0, exact: 0, type: 0, sureWrong: 0, unsure: 0 };
console.log(`${baseline ? 'v1.6 baseline' : 'current'} recogniser — ${corpus.length} synthetic gestures on ${pages.length} Khmer pages`);
console.log('category'.padEnd(30) + 'n'.padStart(5) + '  exact target  gesture type  extra lines  missed lines  nothing  asked first  wrong & sent');
for (const [cat, r] of Object.entries(rows)) {
  console.log(cat.padEnd(30) + String(r.n).padStart(5) + pct(r.exact, r.n).padStart(14) + pct(r.type, r.n).padStart(14) + pct(r.extra, r.n).padStart(13) + pct(r.missed, r.n).padStart(14) + pct(r.none, r.n).padStart(9) + pct(r.unsure, r.n).padStart(13) + pct(r.sureWrong, r.n).padStart(14));
  out.push({ category: cat, n: r.n, exact: r.exact / r.n, type: r.type / r.n, extra: r.extra / r.n, missed: r.missed / r.n, none: r.none / r.n, meanJaccard: r.jacc / r.n, askedFirst: r.unsure / r.n, wrongAndSent: r.sureWrong / r.n });
  T.n += r.n; T.exact += r.exact; T.type += r.type; T.sureWrong += r.sureWrong; T.unsure += r.unsure;
}
console.log('ALL'.padEnd(30) + String(T.n).padStart(5) + pct(T.exact, T.n).padStart(14) + pct(T.type, T.n).padStart(14) + ''.padStart(36) + pct(T.unsure, T.n).padStart(13) + pct(T.sureWrong, T.n).padStart(14) + `   ${(msTotal / T.n).toFixed(2)} ms per gesture`);
if (args.includes('--json')) fs.writeFileSync(args[args.indexOf('--json') + 1], JSON.stringify({ version: baseline ? '1.6.0' : 'current', gestures: T.n, pages: pages.length, exact: T.exact / T.n, type: T.type / T.n, wrongAndSent: T.sureWrong / T.n, askedFirst: T.unsure / T.n, msPerGesture: msTotal / T.n, categories: out }, null, 1));
