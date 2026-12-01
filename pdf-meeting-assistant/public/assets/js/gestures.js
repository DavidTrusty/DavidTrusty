// Gesture recognition (circle/oval, underline, vertical line, area) and
// mapping of strokes to text on the page. Pure functions: all coordinates are
// PDF points of the scale-1 page viewport, so results are independent of
// zoom, scroll, orientation and screen density.

export const MIN_STROKE_LEN = 10; // points; shorter = a tap/dot, ignored

function bbox(pts) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of pts) {
    if (p.x < x0) x0 = p.x; if (p.x > x1) x1 = p.x;
    if (p.y < y0) y0 = p.y; if (p.y > y1) y1 = p.y;
  }
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 };
}

function pathLength(pts) {
  let L = 0;
  for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  return L;
}

/** Resample to roughly uniform spacing to make metrics robust to pen speed. */
export function resample(pts, step) {
  if (pts.length < 2) return pts.slice();
  const out = [pts[0]];
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    let a = out[out.length - 1];
    const b = pts[i];
    let d = Math.hypot(b.x - a.x, b.y - a.y);
    while (acc + d >= step && d > 0) {
      const t = (step - acc) / d;
      const n = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
      out.push(n);
      a = n;
      d = Math.hypot(b.x - a.x, b.y - a.y);
      acc = 0;
    }
    acc += d;
  }
  const last = pts[pts.length - 1];
  if (out[out.length - 1] !== last) out.push(last);
  return out;
}

function pca(pts) {
  let mx = 0, my = 0;
  for (const p of pts) { mx += p.x; my += p.y; }
  mx /= pts.length; my /= pts.length;
  let cxx = 0, cyy = 0, cxy = 0;
  for (const p of pts) {
    const dx = p.x - mx, dy = p.y - my;
    cxx += dx * dx; cyy += dy * dy; cxy += dx * dy;
  }
  cxx /= pts.length; cyy /= pts.length; cxy /= pts.length;
  const tr = cxx + cyy, det = cxx * cyy - cxy * cxy;
  const disc = Math.sqrt(Math.max(0, tr * tr / 4 - det));
  const l1 = tr / 2 + disc, l2 = Math.max(0, tr / 2 - disc);
  const theta = 0.5 * Math.atan2(2 * cxy, cxx - cyy); // major axis angle
  return { l1, l2, theta, thickness: l1 > 0 ? Math.sqrt(l2 / l1) : 0 };
}

function totalTurning(pts) {
  let sum = 0;
  for (let i = 2; i < pts.length; i++) {
    const a1 = Math.atan2(pts[i - 1].y - pts[i - 2].y, pts[i - 1].x - pts[i - 2].x);
    const a2 = Math.atan2(pts[i].y - pts[i - 1].y, pts[i].x - pts[i - 1].x);
    let d = a2 - a1;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    sum += d;
  }
  return Math.abs(sum) * 180 / Math.PI;
}

/**
 * Classify one stroke.
 * @returns {{type:'dot'|'hline'|'vline'|'diag'|'circle', pts, box, len}}
 */
export function classifyStroke(rawPts) {
  const len = pathLength(rawPts);
  const box = bbox(rawPts);
  if (len < MIN_STROKE_LEN || rawPts.length < 2) return { type: 'dot', pts: rawPts, box, len };
  const pts = resample(rawPts, Math.max(1.5, len / 160));
  const size = Math.max(box.w, box.h);
  const first = pts[0], last = pts[pts.length - 1];
  const endGap = Math.hypot(last.x - first.x, last.y - first.y);
  const straightness = endGap / len;
  const { thickness, theta } = pca(pts);
  const turning = totalTurning(pts);
  const angDeg = Math.abs(theta * 180 / Math.PI); // 0 = horizontal, 90 = vertical

  // A flat loop round one line of text is as thin as a line; what tells them apart is how far the
  // pen turned (a loop ≈ 360°, an underline ≈ 0°, an underline drawn there-and-back ≈ 180°).
  let lineLike = (thickness < 0.16 && straightness > 0.6) || (thickness < 0.1 && turning < 205);
  // Three sides of a flat box round a line of text (a loop left open): as thin as a line and the pen
  // only turned ~180°, but it is as tall as a line of text, which an underline drawn there and back is not.
  const minor = Math.min(box.w, box.h);
  if (lineLike && turning >= 140 && minor >= 11) lineLike = false;
  if (lineLike) {
    if (angDeg < 28) return { type: 'hline', pts, box, len };
    if (angDeg > 62) return { type: 'vline', pts, box, len };
    return { type: 'diag', pts, box, len };
  }
  // closed = the ends meet AND the pen really went round (a short hook whose ends are near each other is not a loop)
  const closed = (endGap < size * 0.38 && turning > 165) || turning > 290;
  if (closed) return { type: 'circle', pts, box, len, turning };
  // v1.7 — an unfinished loop: the pen went most of the way round (≥ 200° of turning) but the ends
  // do not meet. It is still a circle; the missing part is closed with a straight line.
  // (A tall narrow shape with that much turning is a bracket with hooked ends, not a loop.)
  if ((turning >= 200 || (turning >= 140 && thickness < 0.1 && minor >= 11)) && !(box.h > box.w * 2.4)) return { type: 'circle', pts, box, len, open: true, turning, sweep: Math.min(1, turning / 360) };
  // Open arcs: a "smile" under text acts as underline; a bracket acts as a
  // vertical marker; anything rounder is treated as an open circle.
  if (turning < 150) {
    // a gentle arc: its chord says what it is, however short it is
    const chord = Math.abs(Math.atan2(last.y - first.y, last.x - first.x) * 180 / Math.PI);
    const ca = chord > 90 ? 180 - chord : chord;
    if (ca < 32) return { type: 'hline', pts, box, len, curved: true };
    if (ca > 58) return { type: 'vline', pts, box, len, curved: true };
  }
  if (box.w > box.h * 2.4) return { type: 'hline', pts, box, len, curved: true };
  if (box.h > box.w * 2.4) return { type: 'vline', pts, box, len, curved: true };
  return { type: 'circle', pts, box, len, open: true, turning, sweep: Math.min(1, turning / 360) };
}

/**
 * Classify a group of strokes drawn within the completion interval.
 * @param {Array<Array<{x:number,y:number}>>} strokes
 */
export function classifyGroup(strokes) {
  const parts = strokes.map(classifyStroke).filter((p) => p.type !== 'dot');
  if (!parts.length) return { gesture: 'none', parts };
  // Two arcs that meet at both ends (e.g. upper and lower half of an oval).
  if (parts.length === 2) {
    const loop = joinArcs(parts[0], parts[1]);
    if (loop) return { gesture: 'circle', parts: [loop] };
  }
  // Several open arcs that together close a loop = one circle.
  if (parts.length > 1 && parts.every((p) => p.type === 'circle' && p.open || p.type === 'diag')) {
    const all = parts.flatMap((p) => p.pts);
    const c = classifyStroke(all);
    if (c.type === 'circle') return { gesture: 'circle', parts: [c] };
  }
  // v1.7 — a circle completed with several separate strokes (any number, any direction, small gaps
  // or overlaps): join them end to end and test the joined path. Parallel strokes of one kind
  // (several underlines, several vertical lines) are never joined.
  const gb = bbox(parts.flatMap((p) => p.pts));
  // (a small closed hook at one end of a bigger mark is a piece of it; a closed loop as big as the whole mark is the mark)
  const wholeLoop = (p) => p.type === 'circle' && !p.open && p.box.w * p.box.h >= gb.w * gb.h * 0.5;
  if (parts.length > 1 && !parts.some(wholeLoop)) {
    const kinds = new Set(parts.map((p) => p.type));
    let sameLines = kinds.size === 1 && (kinds.has('hline') || kinds.has('vline'));
    if (sameLines) {
      // flat arcs can be the halves of a loop: then they bow away from each other.
      // Underlines (straight, or all bowed the same way) never do.
      const bows = parts.map(bow);
      const allBox = bbox(parts.flatMap((p) => p.pts));
      const thr = Math.max(2, Math.min(4, Math.min(allBox.w, allBox.h) * 0.15));     // relative to how tall the whole mark is
      if (bows.some((b) => b >= thr) && bows.some((b) => b <= -thr)) sameLines = false;
    }
    if (!sameLines) {
      const loop = chainLoop(parts);
      if (loop) return { gesture: 'circle', parts: [loop], joined: parts.length };
    }
  }
  const counts = {};
  for (const p of parts) counts[p.type] = (counts[p.type] || 0) + 1;
  const top = Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
  const gesture = { circle: 'circle', hline: 'underline', vline: 'vertical', diag: 'area' }[top] || 'area';
  return { gesture, parts };
}

/** Join strokes end to end (nearest free end first, reversing where needed) and accept the result if it is a loop. */
function chainLoop(parts) {
  const d = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
  const all = parts.flatMap((p) => p.pts);
  const box = bbox(all);
  const size = Math.max(box.w, box.h);
  const maxGap = Math.max(14, size * 0.3);
  const rest = parts.slice().sort((a, b) => b.len - a.len);
  let chain = rest.shift().pts.slice();
  while (rest.length) {
    let best = null;
    const tail = chain[chain.length - 1];
    rest.forEach((p, i) => {
      const a = d(tail, p.pts[0]), b = d(tail, p.pts[p.pts.length - 1]);
      if (!best || Math.min(a, b) < best.gap) best = { i, gap: Math.min(a, b), rev: b < a };
    });
    if (best.gap > maxGap) return null;
    const p = rest.splice(best.i, 1)[0];
    chain = chain.concat(best.rev ? p.pts.slice().reverse() : p.pts);
  }
  const len = pathLength(chain);
  const pts = resample(chain, Math.max(1.5, len / 160));
  const endGap = d(pts[0], pts[pts.length - 1]);
  const turning = totalTurning(resample(chain, Math.max(4, len / 48)));   // coarse: ignores the small kinks at the joins
  if (!(endGap < size * 0.42 || turning > 290)) { if (turning < 200) return null; }
  // the joined path must enclose a real area (a zig-zag of lines does not)
  const area = Math.abs(polyArea(pts));
  if (area < box.w * box.h * 0.4) return null;
  return { type: 'circle', pts, box, len, open: endGap >= size * 0.38, turning, sweep: Math.min(1, turning / 360) };
}
function polyArea(pts) {
  let a = 0;
  for (let i = 0, n = pts.length; i < n; i++) { const p = pts[i], q = pts[(i + 1) % n]; a += p.x * q.y - q.x * p.y; }
  return a / 2;
}

function bow(part) {
  // Signed deviation of the arc's farthest point from its chord.
  const a = part.pts[0], b = part.pts[part.pts.length - 1];
  const dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy) || 1;
  // Orient chords consistently (left→right or top→bottom).
  const flip = (Math.abs(dx) >= Math.abs(dy) ? dx : dy) < 0 ? -1 : 1;
  let best = 0;
  for (const p of part.pts) {
    const d = ((p.x - a.x) * dy - (p.y - a.y) * dx) / L * flip;
    if (Math.abs(d) > Math.abs(best)) best = d;
  }
  return best;
}

function joinArcs(A, B) {
  if (A.type === 'circle' && !A.open) return null;
  if (B.type === 'circle' && !B.open) return null;
  const all = A.pts.concat(B.pts);
  const box = bbox(all);
  const size = Math.max(box.w, box.h);
  const tol = Math.max(14, size * 0.2);
  const d = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
  const a0 = A.pts[0], a1 = A.pts[A.pts.length - 1], b0 = B.pts[0], b1 = B.pts[B.pts.length - 1];
  let polyB;
  if (d(a1, b0) < tol && d(a0, b1) < tol) polyB = B.pts;
  else if (d(a1, b1) < tol && d(a0, b0) < tol) polyB = B.pts.slice().reverse();
  else return null;
  const ba = bow(A), bb = bow(B);
  if (Math.abs(ba) < 4 || Math.abs(bb) < 4 || Math.sign(ba) === Math.sign(bb)) return null;
  const pts = A.pts.concat(polyB);
  return { type: 'circle', pts, box, len: A.len + B.len };
}

/** Non-zero winding point-in-polygon (robust to overlapping loops). */
export function insidePolygon(x, y, poly) {
  let wn = 0;
  for (let i = 0, n = poly.length; i < n; i++) {
    const a = poly[i], b = poly[(i + 1) % n];
    if (a.y <= y) {
      if (b.y > y && (b.x - a.x) * (y - a.y) - (x - a.x) * (b.y - a.y) > 0) wn++;
    } else if (b.y <= y && (b.x - a.x) * (y - a.y) - (x - a.x) * (b.y - a.y) < 0) wn--;
  }
  return wn !== 0;
}

const KH_COMB = /[឴-៓៝]/;
const COENG = 0x17D2;
const midCluster = (str, i) => i > 0 && i < str.length && (KH_COMB.test(str[i]) || str.charCodeAt(i - 1) === COENG || str.charCodeAt(i) === COENG);

// Word boundaries: Khmer is written without spaces between words, so where the browser offers a
// word segmenter (dictionary based for Khmer) it is used; otherwise only spaces count.
let segmenter;
try { segmenter = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter('km', { granularity: 'word' }) : null; } catch (_) { segmenter = null; }
const boundaryCache = new Map();
function wordBoundaries(str) {
  let b = boundaryCache.get(str);
  if (b) return b;
  b = new Set([0, str.length]);
  if (segmenter) { for (const seg of segmenter.segment(str)) b.add(seg.index); }
  for (let i = 1; i < str.length; i++) if (/\s/.test(str[i]) !== /\s/.test(str[i - 1])) b.add(i);
  if (boundaryCache.size > 400) boundaryCache.clear();
  boundaryCache.set(str, b);
  return b;
}
/**
 * Move a cut position to a sensible text boundary: never inside a Khmer syllable (base + coeng +
 * vowels / signs), and onto the nearest word boundary when one is within `reach` characters.
 */
export function snapCut(str, i, reach = 4) {
  const n = str.length;
  i = Math.max(0, Math.min(n, i));
  if (i === 0 || i === n) return i;
  const wb = wordBoundaries(str);
  for (let d = 0; d <= reach; d++) {
    if (i - d >= 0 && wb.has(i - d) && !midCluster(str, i - d)) return i - d;
    if (i + d <= n && wb.has(i + d) && !midCluster(str, i + d)) return i + d;
  }
  let a = i, b = i;
  while (a > 0 && midCluster(str, a)) a--;
  while (b < n && midCluster(str, b)) b++;
  return i - a <= b - i ? a : b;
}
/** Character range of an item for a horizontal fraction, snapped to text boundaries. */
export function sliceRange(str, f0, f1) {
  const n = str.length;
  if (f0 <= 0.04 && f1 >= 0.96) return [0, n];
  let a = snapCut(str, Math.round(f0 * n)), b = snapCut(str, Math.round(f1 * n));
  if (b <= a) {
    // the mark covers less than one word: keep at least the syllable under it
    a = Math.max(0, Math.min(n - 1, Math.floor((f0 + f1) / 2 * n)));
    while (a > 0 && midCluster(str, a)) a--;
    b = a + 1;
    while (b < n && midCluster(str, b)) b++;
  }
  return [a, b];
}
/** Slice item text by a horizontal fraction, respecting Khmer clusters and word boundaries. */
export function sliceText(str, f0, f1) {
  const [a, b] = sliceRange(str, f0, f1);
  return str.slice(a, b);
}

/** How much of a line lies inside a loop. strict = the body of the glyphs (35 % and 65 % height) is inside. */
function lineCoverage(l, poly) {
  let total = 0, strict = 0, loose = 0;
  const items = new Map(), looseItems = new Map();
  const yA = l.y0 + (l.y1 - l.y0) * 0.35, yB = l.y0 + (l.y1 - l.y0) * 0.65;
  l.items.forEach((it, ii) => {
    const w = it.x1 - it.x0;
    if (w <= 0) return;
    const step = Math.max(1.2, Math.min(it.h * 0.25, w / 4));
    let sf = -1, sl = -1, lf = -1, ll = -1;
    for (let x = it.x0 + step / 2; x < it.x1; x += step) {
      total++;
      const a = insidePolygon(x, yA, poly), b = insidePolygon(x, yB, poly);
      if (a && b) { strict++; if (sf < 0) sf = x; sl = x; }
      if (a || b) { loose++; if (lf < 0) lf = x; ll = x; }
    }
    if (sf >= 0) items.set(ii, [Math.max(0, (sf - step / 2 - it.x0) / w), Math.min(1, (sl + step / 2 - it.x0) / w)]);
    if (lf >= 0) looseItems.set(ii, [Math.max(0, (lf - step / 2 - it.x0) / w), Math.min(1, (ll + step / 2 - it.x0) / w)]);
  });
  return { strict: total ? strict / total : 0, loose: total ? loose / total : 0, items, looseItems };
}

/**
 * Map a gesture group to text on the page.
 * @param model text model from buildTextModel (may be null for scanned pages)
 * @returns {{gesture, text, rects, lines:number[], region, strokeBox, confidence:number, doubts:string[],
 *            options:{expand?:number[], shrink?:number[]}}}
 *   confidence < 0.6 means the app should show the selection and ask before sending it to the AI.
 */
export function selectFromGesture(model, group, pageW, pageH) {
  const sel = new Map(); // lineIndex -> Map(itemIndexInLine -> [f0,f1])
  const lines = model ? model.lines : [];
  const medianH = medianLineHeight(lines) || pageH * 0.022;
  let confidence = 1;
  const doubts = [];
  const doubt = (c, why) => { if (c < confidence) confidence = c; if (!doubts.includes(why)) doubts.push(why); };
  const maybe = new Set();     // lines that were close to being selected (offered by "expand")
  const weak = new Set();      // selected lines that were close to being left out (dropped by "shrink")

  const mark = (li, ii, f0, f1) => {
    if (!sel.has(li)) sel.set(li, new Map());
    const m = sel.get(li);
    const prev = m.get(ii);
    m.set(ii, prev ? [Math.min(prev[0], f0), Math.max(prev[1], f1)] : [f0, f1]);
  };
  const markWhole = (li) => lines[li].items.forEach((_, ii) => mark(li, ii, 0, 1));

  for (const part of group.parts) {
    if (part.type === 'circle') {
      const poly = part.pts;
      const pb = part.box;
      const cand = [];
      lines.forEach((l, li) => {
        if (l.y1 < pb.y0 || l.y0 > pb.y1 || l.x1 < pb.x0 || l.x0 > pb.x1) return;
        const c = lineCoverage(l, poly);
        cand.push({ li, l, ...c });
      });
      const maxStrict = Math.max(0, ...cand.map((c) => c.strict));
      const solid = cand.filter((c) => c.strict >= 0.5);
      const big = solid.length >= 3;                       // a loop round a block of text
      const sorted = solid.map((c) => c.strict).sort((a, b) => a - b);
      const snapWhole = big && sorted[Math.floor(sorted.length / 2)] >= 0.8;   // the block is taken line by line, complete
      if (part.open && (part.sweep || 1) < 0.72) doubt(0.5, 'open-loop');
      if (group.joined && group.joined > 2) doubt(0.75, 'joined');
      if (maxStrict === 0) {
        // nothing has its body inside (a small loop over tall glyphs): fall back to "touches"
        for (const c of cand) for (const [ii, f] of c.looseItems) mark(c.li, ii, f[0], f[1]);
        if (cand.length) doubt(0.45, 'thin');
        continue;
      }
      for (const c of cand) {
        if (big) {
          if (c.strict >= 0.4) {
            if (snapWhole) markWhole(c.li); else for (const [ii, f] of c.items) mark(c.li, ii, f[0], f[1]);
            if (c.strict < 0.5) { weak.add(c.li); doubt(0.5, 'edge-line'); }
          } else if (c.strict >= 0.18) { maybe.add(c.li); doubt(0.5, 'edge-line'); }
        } else {
          // one or two lines: the line whose glyphs are really inside; a neighbour that is only clipped stays out
          const take = c.strict >= 0.1 && c.strict >= maxStrict * 0.45;
          if (take) {
            // a loop that holds three quarters of a line means the line (a hand-drawn oval rounds off the corners)
            if (c.strict >= 0.75) markWhole(c.li); else for (const [ii, f] of c.items) mark(c.li, ii, f[0], f[1]);
            if (c.strict < maxStrict * 0.7) { weak.add(c.li); doubt(0.5, 'second-line'); }
          } else if (c.strict >= Math.max(0.06, maxStrict * 0.25)) { maybe.add(c.li); doubt(0.55, 'second-line'); }
        }
      }
      {
        // The short last line of a paragraph (often a single word) sits in the corner that a hand-drawn
        // loop rounds off. If the loop took the line above it and reaches down past it, it belongs.
        for (const c of cand) {
          if (sel.has(c.li) || !sel.has(c.li - 1) || !lines[c.li - 1] || lines[c.li - 1].para !== c.l.para) continue;
          const lastOfPara = !lines[c.li + 1] || lines[c.li + 1].para !== c.l.para;
          if (lastOfPara && (c.l.x1 - c.l.x0) < (lines[c.li - 1].x1 - lines[c.li - 1].x0) * 0.6 && c.l.cy < pb.y1 - c.l.h * 0.1 && c.l.x0 >= pb.x0 - c.l.h) { markWhole(c.li); maybe.delete(c.li); if (c.loose === 0) weak.add(c.li); }
        }
      }
      if (big) {
        // no holes: a short line in the middle of an encircled block belongs to it
        const got = cand.filter((c) => sel.has(c.li)).map((c) => c.li);
        const lo = Math.min(...got), hi = Math.max(...got);
        for (const c of cand) if (!sel.has(c.li) && c.li > lo && c.li < hi && c.loose > 0.3) { if (snapWhole) markWhole(c.li); else for (const [ii, f] of c.looseItems) mark(c.li, ii, f[0], f[1]); maybe.delete(c.li); }
      }
    } else if (part.type === 'hline') {
      const ys = part.pts.map((p) => p.y).sort((a, b) => a - b);
      const y = ys[Math.floor(ys.length / 2)];
      const bowed = (ys[ys.length - 1] - ys[0]);                       // height of the stroke: a slanted or bowed underline
      const x0 = part.box.x0, x1 = part.box.x1;
      const scored = [];
      lines.forEach((l, li) => {
        const ov = Math.min(l.x1, x1) - Math.max(l.x0, x0);
        if (ov < Math.min(20, (x1 - x0) * 0.3)) return;
        // judge the height where the stroke runs under THIS line (a slanted stroke crosses several heights)
        const under = part.pts.filter((p) => p.x >= l.x0 - 2 && p.x <= l.x1 + 2).map((p) => p.y).sort((a, b) => a - b);
        const yl = under.length ? under[Math.floor(under.length / 2)] : y;
        const d = yl - l.cy;
        if (d < -l.h * 0.45 - Math.min(bowed, l.h) * 0.5 || d > l.h * 1.6 + 4 + Math.min(bowed, l.h) * 0.5) return;
        scored.push({ li, through: Math.abs(d) < l.h * 0.25, score: Math.abs(yl - l.y1) + (d < 0 ? l.h : 0) - Math.min(ov, x1 - x0) / Math.max(1, x1 - x0) * l.h * 0.25 });
      });
      scored.sort((a, b) => a.score - b.score);
      const best = scored.length ? scored[0].li : null;
      if (best != null) {
        const l = lines[best];
        if (scored[1] && scored[1].score - scored[0].score < l.h * 0.28) { doubt(0.5, 'between-lines'); maybe.add(scored[1].li); }
        // a line drawn through the middle of the text: an underline placed too high, or meant for the line above?
        const thru = scored.find((c) => c.through);
        if (thru && !part.curved) { doubt(0.5, 'through-text'); if (thru.li !== best) maybe.add(thru.li); else if (lines[best - 1] && lines[best - 1].para === l.para) maybe.add(best - 1); }
        const full = (x1 - x0) >= (l.x1 - l.x0) * 0.7;
        const pad = l.h * 0.25;
        l.items.forEach((it, ii) => {
          if (full) { mark(best, ii, 0, 1); return; }
          const a = Math.max(it.x0, x0 - pad), b = Math.min(it.x1, x1 + pad);
          if (b > a) mark(best, ii, (a - it.x0) / (it.x1 - it.x0), (b - it.x0) / (it.x1 - it.x0));
        });
      }
    } else if (part.type === 'vline') {
      // the long vertical run of the stroke (a bracket's hooks and a brace's curl do not count)
      const xs = part.pts.map((p) => p.x).sort((a, b) => a - b);
      const x = xs[Math.floor(xs.length / 2)];
      const y0 = part.box.y0 - medianH * 0.3, y1 = part.box.y1 + medianH * 0.3;
      let cand = [];
      lines.forEach((l, li) => {
        const ov = Math.min(l.y1, y1) - Math.max(l.y0, y0);
        if (ov < (l.y1 - l.y0) * 0.5) return;
        const dist = l.x0 > x ? l.x0 - x : (x > l.x1 ? x - l.x1 : 0);
        if (dist > pageW * 0.45) return;
        cand.push({ li, l, side: (l.x0 + l.x1) / 2 >= x ? 1 : -1, dist });
      });
      // Prefer the side (column) next to the line.
      const right = cand.filter((c) => c.side > 0), left = cand.filter((c) => c.side < 0);
      if (right.length && left.length) {
        const dR = Math.min(...right.map((c) => c.dist)), dL = Math.min(...left.map((c) => c.dist));
        cand = dR <= dL ? right : left;
        if (Math.abs(dR - dL) < medianH) doubt(0.5, 'which-side');
      }
      const chosen = new Set(cand.map((c) => c.li));
      // Expand to whole paragraphs when most of a paragraph is covered.
      if (model && model.paras) {
        const byPara = new Map();
        for (const li of chosen) {
          const p = lines[li].para;
          byPara.set(p, (byPara.get(p) || 0) + 1);
        }
        for (const [p, cnt] of byPara) {
          const para = model.paras[p];
          if (!para) continue;
          const share = cnt / para.lines.length;
          if (share >= 0.5 || para.lines.length <= 3) {
            for (const pl of para.lines) { if (!chosen.has(pl.index) && share < 0.75 && para.lines.length > 3) weak.add(pl.index); chosen.add(pl.index); }
            if (share < 0.75 && para.lines.length > 3) doubt(0.55, 'part-of-paragraph');
          } else {
            for (const pl of para.lines) if (!chosen.has(pl.index)) maybe.add(pl.index);
            if (share >= 0.3) doubt(0.55, 'part-of-paragraph');
          }
        }
      }
      for (const li of chosen) markWhole(li);
    } else {
      // Area (diagonal line / scribble): items whose centre is in the box.
      const b = part.box;
      const pad = medianH * 0.4;
      lines.forEach((l, li) => {
        l.items.forEach((it, ii) => {
          const cx = (it.x0 + it.x1) / 2, cy = (it.y0 + it.y1) / 2;
          if (cx >= b.x0 - pad && cx <= b.x1 + pad && cy >= b.y0 - pad && cy <= b.y1 + pad) mark(li, ii, 0, 1);
        });
      });
      doubt(0.4, 'unclear-shape');
    }
  }

  const built = buildSelection(model, sel, group, pageW, pageH, medianH);
  if (!built.rects.length && lines.length) doubt(0.3, 'no-text');
  const options = {};
  const cur = built.lines;
  if (cur.length) {
    // "wider": the lines that were nearly selected, and the rest of every paragraph touched
    const wider = new Set([...cur, ...maybe]);
    if (model && model.paras) for (const li of cur) { const para = model.paras[lines[li].para]; if (para) for (const pl of para.lines) wider.add(pl.index); }
    if (wider.size > cur.length) options.expand = [...wider].sort((a, b) => a - b);
    const narrower = cur.filter((li) => !weak.has(li));
    if (narrower.length && narrower.length < cur.length) options.shrink = narrower;
  }
  return { ...built, confidence: Math.round(confidence * 100) / 100, doubts, options };
}

/** Selection of complete lines (used by the "wider" / "narrower" correction). */
export function selectLines(model, lineIdx, gesture, pageW, pageH) {
  const lines = model ? model.lines : [];
  const sel = new Map();
  for (const li of lineIdx) if (lines[li]) sel.set(li, new Map(lines[li].items.map((_, ii) => [ii, [0, 1]])));
  const b = lineIdx.filter((li) => lines[li]).reduce((a, li) => ({ x0: Math.min(a.x0, lines[li].x0), y0: Math.min(a.y0, lines[li].y0), x1: Math.max(a.x1, lines[li].x1), y1: Math.max(a.y1, lines[li].y1) }), { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });
  const group = { gesture, parts: [{ type: 'area', pts: [{ x: b.x0, y: b.y0 }, { x: b.x1, y: b.y1 }], box: b }] };
  return { ...buildSelection(model, sel, group, pageW, pageH, medianLineHeight(lines) || pageH * 0.022), confidence: 1, doubts: [], options: {} };
}

/** Text, highlight rectangles and image region for a set of marked items, in reading order. */
function buildSelection(model, sel, group, pageW, pageH, medianH) {
  const lines = model ? model.lines : [];
  const lineIdx = [...sel.keys()].sort((a, b) => a - b);
  const rects = [];
  const chunks = [];
  const kept = [];
  let prevPara = null;
  for (const li of lineIdx) {
    const l = lines[li];
    const m = sel.get(li);
    const order = [...m.keys()].sort((a, b) => a - b);
    const items = order.map((ii) => l.items[ii]);
    const ranges = order.map((ii) => { const [f0, f1] = m.get(ii); return sliceRange(l.items[ii].str, f0, f1); });
    const slices = order.map((ii, k) => l.items[ii].str.slice(ranges[k][0], ranges[k][1]));
    const text = joinSelected(items, slices);
    if (!text) continue;
    // the highlight shows exactly the text that was taken (after snapping to word / syllable boundaries)
    let rx0 = Infinity, rx1 = -Infinity;
    order.forEach((ii, k) => {
      const it = l.items[ii]; const n = it.str.length || 1;
      if (ranges[k][1] <= ranges[k][0]) return;
      rx0 = Math.min(rx0, it.x0 + ranges[k][0] / n * (it.x1 - it.x0));
      rx1 = Math.max(rx1, it.x0 + ranges[k][1] / n * (it.x1 - it.x0));
    });
    rects.push({ x0: rx0, y0: l.y0, x1: rx1, y1: l.y1 });
    kept.push(li);
    chunks.push((prevPara != null && l.para !== prevPara ? '\n' : (chunks.length ? ' ' : '')) + text);
    prevPara = l.para;
  }
  const text = chunks.join('').trim();

  const strokeBox = bbox(group.parts.flatMap((p) => p.pts));
  let region;
  if (rects.length) {
    const rb = rects.reduce((a, r) => ({ x0: Math.min(a.x0, r.x0), y0: Math.min(a.y0, r.y0), x1: Math.max(a.x1, r.x1), y1: Math.max(a.y1, r.y1) }), { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });
    // The image shows what was marked, including the pen strokes' extent for circles.
    const base = group.gesture === 'circle'
      ? { x0: Math.min(rb.x0, strokeBox.x0), y0: Math.min(rb.y0, strokeBox.y0), x1: Math.max(rb.x1, strokeBox.x1), y1: Math.max(rb.y1, strokeBox.y1) }
      : rb;
    region = pad(base, medianH * 0.5, pageW, pageH);
  } else {
    region = scannedRegion(group, pageW, pageH, medianH);
  }
  return { gesture: group.gesture, text, rects, lines: kept, region, strokeBox };
}

function joinSelected(items, slices) {
  let out = '', prev = null;
  items.forEach((it, i) => {
    const s = slices[i];
    if (!s) return;
    if (prev && out && !/\s$/.test(out) && !/^\s/.test(s) && it.x0 - prev.x1 > Math.max(prev.h, it.h) * 0.22 && !KH_COMB.test(s[0])) out += ' ';
    out += s;
    prev = it;
  });
  return out.replace(/\s+/g, ' ').trim();
}

function medianLineHeight(lines) {
  if (!lines.length) return 0;
  const hs = lines.map((l) => l.y1 - l.y0).sort((a, b) => a - b);
  return hs[Math.floor(hs.length / 2)];
}

function pad(r, m, W, H) {
  return { x0: Math.max(0, r.x0 - m), y0: Math.max(0, r.y0 - m), x1: Math.min(W, r.x1 + m), y1: Math.min(H, r.y1 + m) };
}

/** Region of interest when no usable text exists (scanned pages). */
export function scannedRegion(group, W, H, lineH) {
  const lh = Math.max(lineH || 0, H * 0.02);
  let r = null;
  const add = (b) => { r = r ? { x0: Math.min(r.x0, b.x0), y0: Math.min(r.y0, b.y0), x1: Math.max(r.x1, b.x1), y1: Math.max(r.y1, b.y1) } : b; };
  for (const p of group.parts) {
    const b = p.box;
    if (p.type === 'hline') {
      add({ x0: b.x0 - lh * 0.5, y0: b.y0 - lh * 2.2, x1: b.x1 + lh * 0.5, y1: b.y1 + lh * 0.3 });
    } else if (p.type === 'vline') {
      const x = (b.x0 + b.x1) / 2;
      if (x < W / 2) add({ x0: b.x0 - lh * 0.3, y0: b.y0, x1: W * 0.96, y1: b.y1 });
      else add({ x0: W * 0.04, y0: b.y0, x1: b.x1 + lh * 0.3, y1: b.y1 });
    } else {
      add(b);
    }
  }
  if (!r) r = { x0: 0, y0: 0, x1: W, y1: H };
  return pad(r, lh * 0.4, W, H);
}
