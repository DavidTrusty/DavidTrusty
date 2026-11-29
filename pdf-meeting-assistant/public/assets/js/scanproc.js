// Document-scan image processing (v1.4). Runs entirely on the device — no network,
// no AI. Pure functions on RGBA images {data: Uint8ClampedArray, width, height}, so
// they work in the browser and in Node unit tests.
//
//   detectDocument(img)            → {quad, confidence, method}  (corners TL,TR,BR,BL)
//   warpPerspective(img, quad, o)  → flattened, straightened page
//   estimateSkew(img)              → degrees of text tilt (used when no edges are found)
//   rotate(img, deg) / rotate90(img, k)
//   enhance(img, mode)             → 'original' | 'color' | 'gray' | 'bw'
//   makePdf(pages)                 → Uint8Array PDF built from JPEG pages

export const MODES = ['color', 'original', 'gray', 'bw'];

export function makeImage(width, height, data) {
  return { width, height, data: data || new Uint8ClampedArray(width * height * 4) };
}

/** Luminance (0..255) as Float32Array. */
export function toGray(img) {
  const { data, width, height } = img;
  const g = new Float32Array(width * height);
  for (let i = 0, j = 0; j < g.length; i += 4, j++) g[j] = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
  return g;
}

/** Box-filter downscale so the longest side is ≤ maxSide. Returns {img, scale}. */
export function downscale(img, maxSide) {
  const s = Math.min(1, maxSide / Math.max(img.width, img.height));
  if (s === 1) return { img, scale: 1 };
  const w = Math.max(1, Math.round(img.width * s)), h = Math.max(1, Math.round(img.height * s));
  const out = makeImage(w, h);
  const fx = img.width / w, fy = img.height / h;
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor(y * fy), y1 = Math.max(y0 + 1, Math.floor((y + 1) * fy));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor(x * fx), x1 = Math.max(x0 + 1, Math.floor((x + 1) * fx));
      let r = 0, g = 0, b = 0, n = 0;
      for (let yy = y0; yy < y1; yy++) {
        let k = (yy * img.width + x0) * 4;
        for (let xx = x0; xx < x1; xx++, k += 4) { r += img.data[k]; g += img.data[k + 1]; b += img.data[k + 2]; n++; }
      }
      const o = (y * w + x) * 4;
      out.data[o] = r / n; out.data[o + 1] = g / n; out.data[o + 2] = b / n; out.data[o + 3] = 255;
    }
  }
  return { img: out, scale: w / img.width };
}

/** Separable box blur of a float plane (radius r), repeated `passes` times. */
export function boxBlur(src, w, h, r, passes = 1) {
  let a = src, b = new Float32Array(w * h);
  for (let p = 0; p < passes; p++) {
    for (let y = 0; y < h; y++) {           // horizontal
      let acc = 0; const row = y * w;
      for (let x = -r; x <= r; x++) acc += a[row + Math.min(w - 1, Math.max(0, x))];
      for (let x = 0; x < w; x++) {
        b[row + x] = acc / (2 * r + 1);
        acc += a[row + Math.min(w - 1, x + r + 1)] - a[row + Math.max(0, x - r)];
      }
    }
    const c = a === src ? new Float32Array(w * h) : a;
    for (let x = 0; x < w; x++) {           // vertical
      let acc = 0;
      for (let y = -r; y <= r; y++) acc += b[Math.min(h - 1, Math.max(0, y)) * w + x];
      for (let y = 0; y < h; y++) {
        c[y * w + x] = acc / (2 * r + 1);
        acc += b[Math.min(h - 1, y + r + 1) * w + x] - b[Math.max(0, y - r) * w + x];
      }
    }
    a = c;
  }
  return a;
}

function otsu(g) {
  const hist = new Float64Array(256);
  for (let i = 0; i < g.length; i++) hist[Math.max(0, Math.min(255, g[i] | 0))]++;
  const total = g.length;
  let sum = 0; for (let t = 0; t < 256; t++) sum += t * hist[t];
  let sumB = 0, wB = 0, best = 0, thr = 127;
  for (let t = 0; t < 256; t++) {
    wB += hist[t]; if (!wB) continue;
    const wF = total - wB; if (!wF) break;
    sumB += t * hist[t];
    const mB = sumB / wB, mF = (sum - sumB) / wF;
    const v = wB * wF * (mB - mF) * (mB - mF);
    if (v > best) { best = v; thr = t; }
  }
  return thr;
}

/** Largest 4-connected component of mask==1. Returns {count, pixels (Int32Array of indices)}. */
function largestComponent(mask, w, h) {
  const label = new Int32Array(w * h);
  const stack = new Int32Array(w * h);
  let best = null, cur = 0;
  for (let s = 0; s < mask.length; s++) {
    if (!mask[s] || label[s]) continue;
    cur++;
    let sp = 0, n = 0; stack[sp++] = s; label[s] = cur;
    const px = [];
    while (sp) {
      const p = stack[--sp]; px.push(p); n++;
      const x = p % w, y = (p / w) | 0;
      if (x > 0 && mask[p - 1] && !label[p - 1]) { label[p - 1] = cur; stack[sp++] = p - 1; }
      if (x < w - 1 && mask[p + 1] && !label[p + 1]) { label[p + 1] = cur; stack[sp++] = p + 1; }
      if (y > 0 && mask[p - w] && !label[p - w]) { label[p - w] = cur; stack[sp++] = p - w; }
      if (y < h - 1 && mask[p + w] && !label[p + w]) { label[p + w] = cur; stack[sp++] = p + w; }
    }
    if (!best || n > best.count) best = { count: n, pixels: px };
  }
  return best;
}

/** Convex hull (monotone chain) of the boundary points of a pixel set. */
function hullOfPixels(pixels, w) {
  // Only row extremes are needed for the hull.
  const minX = new Map(), maxX = new Map();
  for (const p of pixels) {
    const x = p % w, y = (p / w) | 0;
    if (!minX.has(y) || x < minX.get(y)) minX.set(y, x);
    if (!maxX.has(y) || x > maxX.get(y)) maxX.set(y, x);
  }
  const pts = [];
  for (const [y, x] of minX) pts.push([x, y]);
  for (const [y, x] of maxX) pts.push([x + 1, y]);
  return convexHull(pts);
}

export function convexHull(points) {
  const p = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [], upper = [];
  for (const q of p) { while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop(); lower.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop(); upper.push(q); }
  upper.pop(); lower.pop();
  return lower.concat(upper);
}

export function polyArea(q) {
  let a = 0;
  for (let i = 0; i < q.length; i++) { const p = q[i], n = q[(i + 1) % q.length]; a += p[0] * n[1] - n[0] * p[1]; }
  return Math.abs(a) / 2;
}

/** Order 4 points as TL, TR, BR, BL (clockwise on screen, starting top-left). */
export function orderQuad(q) {
  const cx = q.reduce((s, p) => s + p[0], 0) / 4, cy = q.reduce((s, p) => s + p[1], 0) / 4;
  const byAngle = q.slice().sort((a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx));
  // byAngle runs clockwise on screen (y down) starting near the left; rotate so that TL (min x+y) is first.
  let k = 0;
  for (let i = 1; i < 4; i++) if (byAngle[i][0] + byAngle[i][1] < byAngle[k][0] + byAngle[k][1]) k = i;
  return [0, 1, 2, 3].map((i) => byAngle[(k + i) % 4].slice());
}

/** Quadrilateral of (nearly) maximum area whose corners are hull vertices. */
function bestQuad(hull) {
  if (hull.length <= 4) return hull.length === 4 ? hull : null;
  const ext = (f) => hull.reduce((b, p) => (f(p) > f(b) ? p : b), hull[0]);
  let q = [ext((p) => -(p[0] + p[1])), ext((p) => p[0] - p[1]), ext((p) => p[0] + p[1]), ext((p) => p[1] - p[0])];
  let area = polyArea(q);
  for (let iter = 0; iter < 6; iter++) {
    let improved = false;
    for (let c = 0; c < 4; c++) {
      for (const p of hull) {
        const t = q.slice(); t[c] = p;
        const a = polyArea(orderQuad(t));
        if (a > area + 1e-6) { q = orderQuad(t); area = a; improved = true; }
      }
    }
    if (!improved) break;
  }
  return orderQuad(q);
}

function quadIsReasonable(q, w, h) {
  const a = polyArea(q) / (w * h);
  if (a < 0.12 || a > 0.985) return false;
  for (let i = 0; i < 4; i++) {           // interior angles between 45° and 135°
    const p = q[(i + 3) % 4], c = q[i], n = q[(i + 1) % 4];
    const v1 = [p[0] - c[0], p[1] - c[1]], v2 = [n[0] - c[0], n[1] - c[1]];
    const cos = (v1[0] * v2[0] + v1[1] * v2[1]) / (Math.hypot(...v1) * Math.hypot(...v2) || 1);
    if (Math.abs(cos) > 0.72) return false;
  }
  return true;
}

function candidateFromMask(mask, w, h, method) {
  const comp = largestComponent(mask, w, h);
  if (!comp || comp.count < w * h * 0.08) return null;
  const hull = hullOfPixels(comp.pixels, w);
  const q = bestQuad(hull);
  if (!q || !quadIsReasonable(q, w, h)) return null;
  const fill = comp.count / Math.max(1, polyArea(q));           // a page fills its quad
  const hullFill = polyArea(q) / Math.max(1, polyArea(hull));    // and its hull is quad-shaped
  const conf = Math.max(0, Math.min(1, (fill - 0.75) / 0.2)) * Math.max(0, Math.min(1, (hullFill - 0.85) / 0.12));
  return { quad: q, confidence: conf, method };
}

/**
 * Find the page in a photo. Returns corners in the input image's pixel coordinates.
 * confidence 0 means "not found" (quad is then the whole image with a small inset).
 */
export function detectDocument(img, { work = 420 } = {}) {
  const { img: small, scale } = downscale(img, work);
  const w = small.width, h = small.height;
  const gray = boxBlur(toGray(small), w, h, 1, 2);
  const cands = [];
  // A) brightness: paper is usually lighter than the table.
  const t = otsu(gray);
  const bright = new Uint8Array(w * h);
  for (let i = 0; i < gray.length; i++) bright[i] = gray[i] > t ? 1 : 0;
  closeMask(bright, w, h, 2);              // join text holes so the page is one blob
  const a = candidateFromMask(bright, w, h, 'brightness');
  if (a) cands.push(a);
  // B) edges: region enclosed by strong edges, for white paper on a light desk.
  const mag = sobel(gray, w, h);
  const sorted = Float32Array.from(mag).sort();
  const et = Math.max(12, sorted[Math.floor(sorted.length * 0.85)]);
  const edge = new Uint8Array(w * h);
  for (let i = 0; i < mag.length; i++) edge[i] = mag[i] > et ? 1 : 0;
  dilate(edge, w, h, 1);
  const outside = floodFromBorder(edge, w, h);
  const inside = new Uint8Array(w * h);
  for (let i = 0; i < inside.length; i++) inside[i] = outside[i] ? 0 : 1;
  const b = candidateFromMask(inside, w, h, 'edges');
  if (b) cands.push(b);
  // Prefer the page's own pixels (brightness) when both methods are equally sure.
  cands.sort((x, y) => (y.confidence - x.confidence) || (x.method === 'brightness' ? -1 : 1));
  const best = cands[0];
  if (!best || best.confidence < 0.15) {
    const ix = img.width * 0.03, iy = img.height * 0.03;
    return { quad: [[ix, iy], [img.width - ix, iy], [img.width - ix, img.height - iy], [ix, img.height - iy]], confidence: 0, method: 'none' };
  }
  return { quad: best.quad.map(([x, y]) => [Math.min(img.width, Math.max(0, x / scale)), Math.min(img.height, Math.max(0, y / scale))]), confidence: best.confidence, method: best.method };
}

function sobel(g, w, h) {
  const m = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    const gx = g[i - w + 1] + 2 * g[i + 1] + g[i + w + 1] - g[i - w - 1] - 2 * g[i - 1] - g[i + w - 1];
    const gy = g[i + w - 1] + 2 * g[i + w] + g[i + w + 1] - g[i - w - 1] - 2 * g[i - w] - g[i - w + 1];
    m[i] = Math.hypot(gx, gy) / 4;
  }
  return m;
}
function dilate(mask, w, h, r) {
  const src = mask.slice();
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (src[y * w + x]) continue;
    let hit = 0;
    for (let dy = -r; dy <= r && !hit; dy++) for (let dx = -r; dx <= r; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx >= 0 && yy >= 0 && xx < w && yy < h && src[yy * w + xx]) { hit = 1; break; }
    }
    mask[y * w + x] = hit;
  }
}
function erode(mask, w, h, r) {
  for (let i = 0; i < mask.length; i++) mask[i] = mask[i] ? 0 : 1;
  dilate(mask, w, h, r);
  for (let i = 0; i < mask.length; i++) mask[i] = mask[i] ? 0 : 1;
}
function closeMask(mask, w, h, r) { dilate(mask, w, h, r); erode(mask, w, h, r); }
function floodFromBorder(wall, w, h) {
  const out = new Uint8Array(w * h), stack = [];
  const push = (p) => { if (!wall[p] && !out[p]) { out[p] = 1; stack.push(p); } };
  for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
  while (stack.length) {
    const p = stack.pop(), x = p % w, y = (p / w) | 0;
    if (x > 0) push(p - 1); if (x < w - 1) push(p + 1); if (y > 0) push(p - w); if (y < h - 1) push(p + w);
  }
  return out;
}

// ------------------------------------------------------------------ perspective
/** Homography H (3x3, row-major, h33 = 1) mapping src[i] → dst[i] for 4 point pairs. */
export function homography(src, dst) {
  const A = [], b = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i], [u, v] = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
  }
  const h = solve(A, b);
  return [...h, 1];
}
function solve(A, b) {
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    const d = M[c][c] || 1e-12;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / d;
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((r, i) => r[n] / (r[i] || 1e-12));
}
export function applyH(H, x, y) {
  const d = H[6] * x + H[7] * y + H[8];
  return [(H[0] * x + H[1] * y + H[2]) / d, (H[3] * x + H[4] * y + H[5]) / d];
}

/** Output size for a quad: average opposite side lengths, long side capped to maxSide. */
export function quadSize(quad, maxSide = 2600) {
  const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  let w = (d(quad[0], quad[1]) + d(quad[3], quad[2])) / 2;
  let h = (d(quad[0], quad[3]) + d(quad[1], quad[2])) / 2;
  const s = Math.min(1.25, maxSide / Math.max(w, h));   // allow slight upscaling for small text
  return { w: Math.max(8, Math.round(w * s)), h: Math.max(8, Math.round(h * s)) };
}

/** Flatten the quad (TL,TR,BR,BL in img pixels) into a w×h rectangle (bilinear sampling). */
export function warpPerspective(img, quad, { maxSide = 2600, w, h } = {}) {
  if (!w || !h) ({ w, h } = quadSize(quad, maxSide));
  const H = homography([[0, 0], [w, 0], [w, h], [0, h]], quad);
  const out = makeImage(w, h);
  const sw = img.width, sh = img.height, s = img.data, o = out.data;
  for (let y = 0; y < h; y++) {
    const yy = y + 0.5;
    // incremental projective mapping along the row
    let X = H[0] * 0.5 + H[1] * yy + H[2], Y = H[3] * 0.5 + H[4] * yy + H[5], D = H[6] * 0.5 + H[7] * yy + H[8];
    for (let x = 0; x < w; x++) {
      const sx = X / D - 0.5, sy = Y / D - 0.5;
      const x0 = Math.floor(sx), y0 = Math.floor(sy), fx = sx - x0, fy = sy - y0;
      const xa = Math.min(sw - 1, Math.max(0, x0)), xb = Math.min(sw - 1, Math.max(0, x0 + 1));
      const ya = Math.min(sh - 1, Math.max(0, y0)), yb = Math.min(sh - 1, Math.max(0, y0 + 1));
      const i00 = (ya * sw + xa) * 4, i10 = (ya * sw + xb) * 4, i01 = (yb * sw + xa) * 4, i11 = (yb * sw + xb) * 4;
      const k = (y * w + x) * 4;
      for (let c = 0; c < 3; c++) {
        const top = s[i00 + c] + (s[i10 + c] - s[i00 + c]) * fx;
        const bot = s[i01 + c] + (s[i11 + c] - s[i01 + c]) * fx;
        o[k + c] = top + (bot - top) * fy;
      }
      o[k + 3] = 255;
      X += H[0]; Y += H[3]; D += H[6];
    }
  }
  return out;
}

// ------------------------------------------------------------------ rotation / skew
export function rotate90(img, k) {
  k = ((k % 4) + 4) % 4;
  if (!k) return img;
  const { width: w, height: h, data: s } = img;
  const W = k % 2 ? h : w, H = k % 2 ? w : h;
  const out = makeImage(W, H), o = out.data;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let X, Y;
    if (k === 1) { X = h - 1 - y; Y = x; } else if (k === 2) { X = w - 1 - x; Y = h - 1 - y; } else { X = y; Y = w - 1 - x; }
    const a = (y * w + x) * 4, b = (Y * W + X) * 4;
    o[b] = s[a]; o[b + 1] = s[a + 1]; o[b + 2] = s[a + 2]; o[b + 3] = 255;
  }
  return out;
}

/** Rotate by a small angle (degrees, clockwise positive) around the centre; white fill. */
export function rotate(img, deg) {
  if (Math.abs(deg) < 0.05) return img;
  const a = -deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  const w = img.width, h = img.height, cx = w / 2, cy = h / 2;
  const out = makeImage(w, h); out.data.fill(255);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = x - cx, dy = y - cy;
    const sx = Math.round(c * dx - s * dy + cx), sy = Math.round(s * dx + c * dy + cy);
    if (sx < 0 || sy < 0 || sx >= w || sy >= h) continue;
    const i = (sy * w + sx) * 4, k = (y * w + x) * 4;
    out.data[k] = img.data[i]; out.data[k + 1] = img.data[i + 1]; out.data[k + 2] = img.data[i + 2];
  }
  return out;
}

/**
 * Estimate text-line tilt (degrees, clockwise positive) by maximising the variance of
 * the row profile of dark pixels over candidate angles. Range ±maxDeg.
 */
export function estimateSkew(img, { maxDeg = 12, step = 0.25 } = {}) {
  const { img: small } = downscale(img, 700);
  const w = small.width, h = small.height, g = toGray(small);
  const t = otsu(g);
  const pts = [];
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 2) if (g[y * w + x] < t - 10) pts.push(x - w / 2, y - h / 2);
  if (pts.length < 200) return 0;
  let best = 0, bestV = -1;
  const bins = new Float64Array(h * 2 + 4);
  for (let d = -maxDeg; d <= maxDeg + 1e-9; d += step) {
    const a = d * Math.PI / 180, s = Math.sin(a), c = Math.cos(a);
    bins.fill(0);
    for (let i = 0; i < pts.length; i += 2) {
      const r = Math.round(-pts[i] * s + pts[i + 1] * c + h);
      if (r >= 0 && r < bins.length) bins[r]++;
    }
    let v = 0; for (let i = 1; i < bins.length; i++) { const dd = bins[i] - bins[i - 1]; v += dd * dd; }
    if (v > bestV) { bestV = v; best = d; }
  }
  return best;
}

// ------------------------------------------------------------------ enhancement
/** Slowly varying paper/illumination level per channel (text and stamps removed). */
function background(img, ch) {
  const f = Math.max(4, Math.round(Math.max(img.width, img.height) / 90));
  const w = Math.ceil(img.width / f), h = Math.ceil(img.height / f);
  const planes = [];
  for (const c of ch) {
    const p = new Float32Array(w * h);
    // block maximum ≈ paper brightness inside each block (ink is darker)
    for (let by = 0; by < h; by++) for (let bx = 0; bx < w; bx++) {
      let m = 0;
      const y1 = Math.min(img.height, (by + 1) * f), x1 = Math.min(img.width, (bx + 1) * f);
      for (let y = by * f; y < y1; y += 2) for (let x = bx * f; x < x1; x += 2) {
        const v = c === 'L' ? lum(img.data, (y * img.width + x) * 4) : img.data[(y * img.width + x) * 4 + c];
        if (v > m) m = v;
      }
      p[by * w + bx] = m;
    }
    // close gaps left by large dark areas (stamps, photos): grow max, then smooth
    const q = p.slice();
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let m = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = Math.min(w - 1, Math.max(0, x + dx)), yy = Math.min(h - 1, Math.max(0, y + dy));
        m = Math.max(m, p[yy * w + xx]);
      }
      q[y * w + x] = m;
    }
    planes.push(boxBlur(q, w, h, 2, 2));
  }
  return { planes, w, h, f };
}
const lum = (d, i) => 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
function sampleBg(bg, plane, x, y) {
  const fx = Math.min(bg.w - 1.001, Math.max(0, x / bg.f - 0.5)), fy = Math.min(bg.h - 1.001, Math.max(0, y / bg.f - 0.5));
  const x0 = fx | 0, y0 = fy | 0, ax = fx - x0, ay = fy - y0, p = bg.planes[plane], w = bg.w;
  const a = p[y0 * w + x0], b = p[y0 * w + x0 + 1], c = p[(y0 + 1) * w + x0], d = p[(y0 + 1) * w + x0 + 1];
  return (a + (b - a) * ax) + ((c + (d - c) * ax) - (a + (b - a) * ax)) * ay;
}

/** Remove shadows / uneven light: each channel divided by its local paper level. */
export function flattenLight(img) {
  const bg = background(img, [0, 1, 2]);
  const out = makeImage(img.width, img.height), s = img.data, o = out.data;
  for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
    const k = (y * img.width + x) * 4;
    for (let c = 0; c < 3; c++) o[k + c] = Math.min(255, (s[k + c] / Math.max(24, sampleBg(bg, c, x, y))) * 250);
    o[k + 3] = 255;
  }
  return out;
}

function percentile(hist, total, p) {
  let acc = 0;
  for (let i = 0; i < 256; i++) { acc += hist[i]; if (acc >= total * p) return i; }
  return 255;
}

/**
 * Enhancement modes. All keep the full resolution (small Khmer text, signatures, stamps).
 *  original — untouched;  color — shadows removed, white paper, crisper ink, colours kept;
 *  gray — shadows removed, grayscale, stretched contrast;  bw — adaptive black & white.
 */
export function enhance(img, mode = 'color') {
  if (mode === 'original') return img;
  const flat = flattenLight(img);
  const { width: w, height: h } = flat, d = flat.data;
  const hist = new Float64Array(256);
  for (let i = 0; i < d.length; i += 4) hist[lum(d, i) | 0]++;
  const lo = Math.min(120, percentile(hist, w * h, 0.01));
  const hi = Math.max(lo + 60, Math.min(250, percentile(hist, w * h, 0.6)));   // most of the page is paper
  const out = makeImage(w, h), o = out.data;
  if (mode === 'color' || mode === 'gray') {
    const lut = new Uint8ClampedArray(256);
    for (let v = 0; v < 256; v++) {
      const t = Math.min(1, Math.max(0, (v - lo) / (hi - lo)));
      lut[v] = 255 * Math.pow(t, 1.15);        // slightly darker mid-tones = crisper thin strokes
    }
    for (let i = 0; i < d.length; i += 4) {
      if (mode === 'gray') { const v = lut[lum(d, i) | 0]; o[i] = o[i + 1] = o[i + 2] = v; }
      else {
        const L = lum(d, i), nl = lut[L | 0];
        // new lightness, original colour difference (chroma) kept and slightly boosted, so red
        // stamps, blue signatures and highlighter marks stay coloured while the paper turns white
        for (let c = 0; c < 3; c++) o[i + c] = nl + (d[i + c] - L) * 1.35;
      }
      o[i + 3] = 255;
    }
    return out;
  }
  // bw: adaptive threshold (Bradley) on the flattened luminance, using an integral image
  const g = new Float32Array(w * h);
  for (let i = 0, j = 0; j < g.length; i += 4, j++) g[j] = lum(d, i);
  const ii = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) { row += g[y * w + x]; ii[(y + 1) * (w + 1) + x + 1] = ii[y * (w + 1) + x + 1] + row; }
  }
  const r = Math.max(8, Math.round(Math.max(w, h) / 60));
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
      const n = (x1 - x0) * (y1 - y0);
      const sum = ii[y1 * (w + 1) + x1] - ii[y0 * (w + 1) + x1] - ii[y1 * (w + 1) + x0] + ii[y0 * (w + 1) + x0];
      const v = g[y * w + x];
      const black = v < (sum / n) * 0.86 && v < 215;
      const k = (y * w + x) * 4;
      o[k] = o[k + 1] = o[k + 2] = black ? 0 : 255; o[k + 3] = 255;
    }
  }
  return out;
}

// ------------------------------------------------------------------ PDF export
/**
 * Minimal PDF (1.4) with one JPEG per page, drawn full-page. pages: [{jpeg: Uint8Array, w, h}].
 * Page size: A4 width (595 pt) with the image's aspect ratio. Built locally, no library.
 */
export function makePdf(pages, { title = 'Scanned document' } = {}) {
  const enc = new TextEncoder();
  const parts = [], offsets = [];
  let len = 0;
  const add = (x) => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); len += b.length; };
  add('%PDF-1.4\n%\xC0\xC1\xC2\xC3\n');
  const n = pages.length;
  // objects: 1 catalog, 2 pages, 3 info, then per page: page, image, content
  const pageId = (i) => 4 + i * 3, imgId = (i) => 5 + i * 3, conId = (i) => 6 + i * 3;
  const obj = (id, body) => { offsets[id] = len; add(`${id} 0 obj\n`); for (const b of [].concat(body)) add(b); add('\nendobj\n'); };
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Count ${n} /Kids [${pages.map((_, i) => `${pageId(i)} 0 R`).join(' ')}] >>`);
  const t = title.replace(/[^\x20-\x7E]/g, '').replace(/[()\\]/g, '');
  obj(3, `<< /Producer (AI Meeting Assistant scanner) /Title (${t}) >>`);
  pages.forEach((p, i) => {
    const W = 595, H = Math.round(595 * p.h / p.w);
    obj(pageId(i), `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /Im0 ${imgId(i)} 0 R >> >> /Contents ${conId(i)} 0 R >>`);
    obj(imgId(i), [`<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`, p.jpeg, '\nendstream']);
    const content = `q ${W} 0 0 ${H} 0 0 cm /Im0 Do Q`;
    obj(conId(i), `<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  });
  const xref = len, count = 4 + n * 3;
  let x = `xref\n0 ${count}\n0000000000 65535 f \n`;
  for (let id = 1; id < count; id++) x += String(offsets[id]).padStart(10, '0') + ' 00000 n \n';
  add(x);
  add(`trailer\n<< /Size ${count} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(len);
  let o = 0; for (const b of parts) { out.set(b, o); o += b.length; }
  return out;
}
