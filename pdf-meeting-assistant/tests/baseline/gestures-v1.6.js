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

  const lineLike = (thickness < 0.16 && straightness > 0.6) || (thickness < 0.1);
  if (lineLike) {
    if (angDeg < 28) return { type: 'hline', pts, box, len };
    if (angDeg > 62) return { type: 'vline', pts, box, len };
    return { type: 'diag', pts, box, len };
  }
  const closed = endGap < size * 0.38 || turning > 290;
  if (closed) return { type: 'circle', pts, box, len };
  // Open arcs: a "smile" under text acts as underline; a bracket acts as a
  // vertical marker; anything rounder is treated as an open circle.
  if (box.w > box.h * 2.4) return { type: 'hline', pts, box, len };
  if (box.h > box.w * 2.4) return { type: 'vline', pts, box, len };
  return { type: 'circle', pts, box, len, open: true };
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
  const counts = {};
  for (const p of parts) counts[p.type] = (counts[p.type] || 0) + 1;
  const top = Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
  const gesture = { circle: 'circle', hline: 'underline', vline: 'vertical', diag: 'area' }[top] || 'area';
  return { gesture, parts };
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
  const tol = Math.max(10, size * 0.08);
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
/** Slice item text by a horizontal fraction, respecting Khmer clusters and Latin words. */
export function sliceText(str, f0, f1) {
  if (f0 <= 0.04 && f1 >= 0.96) return str;
  const n = str.length;
  let a = Math.max(0, Math.min(n, Math.round(f0 * n)));
  let b = Math.max(0, Math.min(n, Math.round(f1 * n)));
  if (b <= a) return '';
  while (a > 0 && (KH_COMB.test(str[a]) || str.charCodeAt(a - 1) === 0x17D2)) a--;
  while (b < n && (KH_COMB.test(str[b]) || str.charCodeAt(b - 1) === 0x17D2)) b++;
  // Snap to the nearest space (word / Khmer phrase boundary) when it is close,
  // so a slightly short pen stroke does not cut a word in half.
  const SNAP = 12;
  for (let k = 0; k < SNAP && a > 0 && !/\s/.test(str[a - 1]); k++) {
    if (k === SNAP - 1) { a = Math.max(0, Math.round(f0 * n)); while (a > 0 && (KH_COMB.test(str[a]) || str.charCodeAt(a - 1) === 0x17D2)) a--; break; }
    a--;
  }
  for (let k = 0; k < SNAP && b < n && !/\s/.test(str[b]); k++) {
    if (k === SNAP - 1) { b = Math.min(n, Math.round(f1 * n)); while (b < n && (KH_COMB.test(str[b]) || str.charCodeAt(b - 1) === 0x17D2)) b++; break; }
    b++;
  }
  return str.slice(a, b);
}

function itemFractionInPolygon(it, poly) {
  const w = it.x1 - it.x0;
  const step = Math.max(1.2, Math.min(it.h * 0.25, w / 4));
  // Sample the vertical middle of the glyph band (Khmer body sits ~55% down).
  const ys = [it.y0 + (it.y1 - it.y0) * 0.45, it.y0 + (it.y1 - it.y0) * 0.65];
  let first = -1, last = -1;
  for (let x = it.x0 + step / 2, i = 0; x < it.x1; x += step, i++) {
    if (insidePolygon(x, ys[0], poly) || insidePolygon(x, ys[1], poly)) {
      if (first < 0) first = x;
      last = x;
    }
  }
  if (first < 0) return null;
  return [Math.max(0, (first - step / 2 - it.x0) / w), Math.min(1, (last + step / 2 - it.x0) / w)];
}

/**
 * Map a gesture group to text on the page.
 * @param model text model from buildTextModel (may be null for scanned pages)
 * @returns {{gesture, text, rects, lines:number[], region, strokeBox}}
 */
export function selectFromGesture(model, group, pageW, pageH) {
  const sel = new Map(); // lineIndex -> Map(itemIndexInLine -> [f0,f1])
  const lines = model ? model.lines : [];
  const medianH = medianLineHeight(lines) || pageH * 0.022;

  const mark = (li, ii, f0, f1) => {
    if (!sel.has(li)) sel.set(li, new Map());
    const m = sel.get(li);
    const prev = m.get(ii);
    m.set(ii, prev ? [Math.min(prev[0], f0), Math.max(prev[1], f1)] : [f0, f1]);
  };

  for (const part of group.parts) {
    if (part.type === 'circle') {
      const poly = part.pts;
      const pb = part.box;
      lines.forEach((l, li) => {
        if (l.y1 < pb.y0 || l.y0 > pb.y1 || l.x1 < pb.x0 || l.x0 > pb.x1) return;
        l.items.forEach((it, ii) => {
          const f = itemFractionInPolygon(it, poly);
          if (f) mark(li, ii, f[0], f[1]);
        });
      });
    } else if (part.type === 'hline') {
      const ys = part.pts.map((p) => p.y).sort((a, b) => a - b);
      const y = ys[Math.floor(ys.length / 2)];
      const x0 = part.box.x0, x1 = part.box.x1;
      let best = null, bestScore = Infinity;
      lines.forEach((l, li) => {
        const ov = Math.min(l.x1, x1) - Math.max(l.x0, x0);
        if (ov < Math.min(20, (x1 - x0) * 0.3)) return;
        const d = y - l.cy;
        if (d < -l.h * 0.45 || d > l.h * 1.6 + 4) return;
        const score = Math.abs(y - l.y1) + (d < 0 ? l.h : 0);
        if (score < bestScore) { bestScore = score; best = li; }
      });
      if (best != null) {
        const l = lines[best];
        const pad = l.h * 0.6;
        const full = (x1 - x0) >= (l.x1 - l.x0) * 0.7;
        l.items.forEach((it, ii) => {
          if (full) { mark(best, ii, 0, 1); return; }
          const a = Math.max(it.x0, x0 - pad), b = Math.min(it.x1, x1 + pad);
          if (b > a) mark(best, ii, (a - it.x0) / (it.x1 - it.x0), (b - it.x0) / (it.x1 - it.x0));
        });
      }
    } else if (part.type === 'vline') {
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
          if (cnt / para.lines.length >= 0.5 || para.lines.length <= 3) {
            for (const pl of para.lines) chosen.add(pl.index);
          }
        }
      }
      for (const li of chosen) lines[li].items.forEach((_, ii) => mark(li, ii, 0, 1));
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
    }
  }

  // Build text and highlight rects in reading order.
  const lineIdx = [...sel.keys()].sort((a, b) => a - b);
  const rects = [];
  const chunks = [];
  let prevPara = null;
  for (const li of lineIdx) {
    const l = lines[li];
    const m = sel.get(li);
    const order = [...m.keys()].sort((a, b) => a - b);
    const items = order.map((ii) => l.items[ii]);
    const slices = order.map((ii) => { const [f0, f1] = m.get(ii); return sliceText(l.items[ii].str, f0, f1); });
    const text = joinSelected(items, slices);
    if (!text) continue;
    let rx0 = Infinity, rx1 = -Infinity;
    order.forEach((ii) => {
      const it = l.items[ii]; const [f0, f1] = m.get(ii);
      rx0 = Math.min(rx0, it.x0 + f0 * (it.x1 - it.x0));
      rx1 = Math.max(rx1, it.x0 + f1 * (it.x1 - it.x0));
    });
    rects.push({ x0: rx0, y0: l.y0, x1: rx1, y1: l.y1 });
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
  return { gesture: group.gesture, text, rects, lines: lineIdx, region, strokeBox };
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
