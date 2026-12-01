// v1.7 ink engine — pure drawing and stroke-shaping helpers shared by the document viewer and the
// practice area. No DOM access apart from the 2D context that is passed in.
//
// A stroke is a list of points {nx, ny, w?} in normalised page coordinates (0–1 of the page width /
// height), so it stays aligned at every zoom level. `w` is an optional relative width for that
// point (pressure, tilt, speed or nib angle, decided while writing). Strokes saved by v1.3–v1.6
// have no `w` and no pen type: they are drawn with a constant width, exactly as before.

export const PEN_TYPES = ['pen', 'ball', 'fountain'];
const NIB = -Math.PI / 4;            // fountain nib: thin on strokes running down-left → up-right

/** Base line width in canvas pixels for a note style on a canvas W pixels wide. */
export function baseWidth(style, W) {
  return Math.max(1.2, (style.width || 0.0035) * W * (style.highlighter ? 4 : 1));
}
export function hasVariableWidth(pts) {
  // strokes are either fully shaped or not at all; checking a few points is enough
  return pts.length > 1 && (pts[0].w !== undefined || pts[pts.length >> 1].w !== undefined);
}

/**
 * Add the curve from point i to point i+1 to the current path (the pen is already at point i).
 * The curve passes THROUGH every input point (Catmull-Rom spline as a cubic Bézier), so nothing is
 * pulled inward or rounded off; tangents are limited so unevenly spaced samples cannot overshoot.
 */
function seg(ctx, pts, W, H, i) {
  const n = pts.length;
  const p0 = pts[i > 0 ? i - 1 : i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2 < n ? i + 2 : i + 1];
  const x1 = p1.nx * W, y1 = p1.ny * H, x2 = p2.nx * W, y2 = p2.ny * H;
  const d = Math.hypot(x2 - x1, y2 - y1);
  if (d < 1.5) { ctx.lineTo(x2, y2); return; }            // samples this close: a straight piece is exact
  let ax = (p2.nx - p0.nx) * W / 6, ay = (p2.ny - p0.ny) * H / 6;
  let bx = (p3.nx - p1.nx) * W / 6, by = (p3.ny - p1.ny) * H / 6;
  const lim = d * 0.45;
  const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
  if (la > lim) { ax *= lim / la; ay *= lim / la; }
  if (lb > lim) { bx *= lim / lb; by *= lim / lb; }
  ctx.bezierCurveTo(x1 + ax, y1 + ay, x2 - bx, y2 - by, x2, y2);
}

/** One smooth path through points from…to. */
export function tracePath(ctx, pts, W, H, from = 0, to = pts.length - 1) {
  if (to < from) return;
  ctx.moveTo(pts[from].nx * W, pts[from].ny * H);
  if (to === from) { ctx.lineTo(pts[from].nx * W + 0.01, pts[from].ny * H + 0.01); return; }
  for (let i = from; i < to; i++) seg(ctx, pts, W, H, i);
}

/**
 * Stroke the segments fromSeg…toSeg (segment i joins point i and point i+1) with the width of their
 * points. Used both for whole strokes and for adding to a stroke while it is being written.
 * Segments of (nearly) equal width share one path.
 */
export function drawPieces(ctx, pts, base, W, H, fromSeg, toSeg) {
  const n = pts.length;
  if (n < 2) return;
  const wq = (i) => { const a = pts[i].w === undefined ? 1 : pts[i].w, b = pts[i + 1].w === undefined ? 1 : pts[i + 1].w; return Math.max(0.6, Math.round(base * (a + b) / 2 * 2) / 2); };
  let open = false, curW = -1;
  for (let i = Math.max(0, fromSeg); i <= Math.min(n - 2, toSeg); i++) {
    const w = wq(i);
    if (!open || w !== curW) {
      if (open) ctx.stroke();
      ctx.beginPath(); ctx.lineWidth = w; curW = w; open = true;
      ctx.moveTo(pts[i].nx * W, pts[i].ny * H);
    }
    seg(ctx, pts, W, H, i);
  }
  if (open) ctx.stroke();
}

/** Set the context up for a Note-Pen stroke. Returns the base width. */
export function applyNoteStyle(ctx, style, W) {
  ctx.globalAlpha = style.highlighter ? 0.35 : 1;
  ctx.strokeStyle = style.color || '#14284b';
  ctx.lineCap = style.highlighter ? 'butt' : 'round';
  ctx.lineJoin = 'round';
  const base = baseWidth(style, W);
  ctx.lineWidth = base;
  return base;
}

/** Draw one complete handwritten stroke (annotation). */
export function drawStroke(ctx, pts, style, W, H) {
  if (!pts.length) return;
  const base = applyNoteStyle(ctx, style, W);
  if (!style.highlighter && hasVariableWidth(pts)) { drawPieces(ctx, pts, base, W, H, 0, pts.length - 2); return; }
  ctx.beginPath();
  tracePath(ctx, pts, W, H);
  ctx.stroke();
}

/** Normalised bounding box of a stroke, padded by its line width (page-width units; y padded by aspect). */
export function strokeBox(pts, style, aspect = 1.414) {
  let x0 = 1, y0 = 1, x1 = 0, y1 = 0, wmax = 1;
  for (const p of pts) { if (p.nx < x0) x0 = p.nx; if (p.nx > x1) x1 = p.nx; if (p.ny < y0) y0 = p.ny; if (p.ny > y1) y1 = p.ny; if (p.w > wmax) wmax = p.w; }
  const pad = (style.width || 0.0035) * (style.highlighter ? 4 : 1) * wmax * 0.75 + 0.004;
  return { x0: x0 - pad, y0: y0 - pad / aspect * 1.6, x1: x1 + pad, y1: y1 + pad / aspect * 1.6 };
}
export const boxesTouch = (a, b) => a.x0 <= b.x1 && a.x1 >= b.x0 && a.y0 <= b.y1 && a.y1 >= b.y0;

/**
 * Turns raw pointer samples into stroke points: drops duplicates, applies the (small) smoothing the
 * user chose, and works out the relative width of each point.
 *   opts: {type:'pen'|'ball'|'fountain'|'plain', pointerType, pressure:0–1, smoothing:0–0.5, tilt:boolean}
 * 'plain' (AI Pen, highlighter, eraser) and 'ball' produce points without width.
 */
export class StrokeShaper {
  constructor(opts) {
    this.o = { type: 'plain', pointerType: 'pen', pressure: 0.6, smoothing: 0, tilt: false, ...opts };
    this.px = null; this.py = null; this.t = 0; this.v = 0; this.w = 1;
    this.realPressure = false;
    this.count = 0;
    this.shaped = this.o.type === 'pen' || this.o.type === 'fountain';
  }
  /**
   * @param s {x, y, pressure, tiltX, tiltY, altitudeAngle, t}  x / y in CSS pixels
   * @returns {x, y, w?} the point to store (CSS pixels), or null when the sample adds nothing
   */
  add(s) {
    let x = s.x, y = s.y;
    if (this.px !== null) {
      const dx = x - this.px, dy = y - this.py;
      const dist = Math.hypot(dx, dy);
      if (dist < 0.35) return null;                        // the pen did not really move
      const k = this.o.smoothing;
      if (k > 0) { x = this.px + dx * (1 - k); y = this.py + dy * (1 - k); }
      const dt = Math.max(1, (s.t || 0) - this.t);
      const v = Math.hypot(x - this.px, y - this.py) / dt;  // CSS px per ms
      this.v = this.count < 2 ? v : this.v + (v - this.v) * 0.35;
      this.dir = Math.atan2(y - this.py, x - this.px);
    }
    this.raw = { x: s.x, y: s.y };
    this.px = x; this.py = y; this.t = s.t || 0; this.count++;
    if (!this.shaped) return { x, y };
    let f;
    const p = s.pressure;
    if (this.o.pointerType === 'pen' && p > 0 && p !== 0.5 && p !== 1) this.realPressure = true;
    if (this.realPressure && p > 0) f = 0.35 + 1.45 * Math.pow(Math.min(1, p), 0.8);         // light 0.35× … firm 1.8×
    else f = Math.max(0.62, Math.min(1.28, 1.3 - 0.24 * this.v));                           // no pressure sensor: slower = fuller
    let w = 1 + (f - 1) * this.o.pressure * (this.realPressure ? 1 : 0.8);
    if (this.o.type === 'fountain') {
      const nib = this.dir === undefined ? 0.75 : 0.5 + 0.95 * Math.abs(Math.sin(this.dir - NIB));
      w = nib * (1 + (w - 1) * 0.5);
    }
    if (this.o.tilt) {
      let deg = 0;
      if (typeof s.altitudeAngle === 'number' && s.altitudeAngle > 0 && s.altitudeAngle < Math.PI / 2) deg = 90 - s.altitudeAngle * 180 / Math.PI;
      else if (s.tiltX || s.tiltY) deg = Math.max(Math.abs(s.tiltX || 0), Math.abs(s.tiltY || 0));
      if (deg > 20) w *= 1 + 0.5 * Math.min(1, (deg - 20) / 40);                             // a flatter pen gives a broader line
    }
    this.w = this.count <= 1 ? w : this.w + (w - this.w) * 0.45;
    return { x, y, w: Math.round(Math.max(0.3, Math.min(2.4, this.w)) * 100) / 100 };
  }
  /** With smoothing the ink trails the pen slightly; this returns the last true position so the stroke ends under the pen. */
  finish() {
    if (!this.raw || this.o.smoothing <= 0 || (Math.abs(this.raw.x - this.px) < 0.5 && Math.abs(this.raw.y - this.py) < 0.5)) return null;
    return this.shaped ? { x: this.raw.x, y: this.raw.y, w: Math.round(this.w * 100) / 100 } : { x: this.raw.x, y: this.raw.y };
  }
}

/** Presets shown in the pen settings. */
export const PEN_PRESETS = {
  fast: { smoothing: 0, pressure: 0.5, delay: 420, palm: 'low' },
  balanced: { smoothing: 0.12, pressure: 0.6, delay: 650, palm: 'normal' },
  precision: { smoothing: 0.25, pressure: 0.75, delay: 950, palm: 'high' },
};
export const PALM_LEVELS = {
  //          after pen: ignore touches   fingers only navigate   largest finger contact   finger must move this far to scroll
  low: { graceMs: 400, navOnlyMs: 1000, maxContact: 72, slop: 8 },
  normal: { graceMs: 700, navOnlyMs: 2500, maxContact: 56, slop: 14 },
  high: { graceMs: 1200, navOnlyMs: 6000, maxContact: 44, slop: 22 },
};

/**
 * Palm rejection decision for a finger / palm contact that has just landed.
 * @param t {width, height}              contact size in CSS px (0 when the device does not report it)
 * @param s {setting:'auto'|'finger'|'stylus', sincePen:number (ms since the stylus last touched or hovered; Infinity = never),
 *           penDown:boolean, level:PALM_LEVELS[..], drawMode:boolean, otherTouches:number}
 * @returns 'palm' (ignore completely) | 'nav' (may scroll / zoom, cannot draw) | 'draw'
 */
export function classifyTouch(t, s) {
  const L = s.level || PALM_LEVELS.normal;
  const size = Math.max(t.width || 0, t.height || 0);
  const penRecent = s.sincePen < L.navOnlyMs;
  if (s.penDown) return 'palm';                                   // the stylus is on the glass: anything else is the hand
  if (s.sincePen < L.graceMs) return 'palm';                      // between two strokes / while hovering
  if (penRecent && size > L.maxContact) return 'palm';            // a broad contact while the stylus is in use
  if (s.sincePen !== Infinity && size > L.maxContact * 1.9) return 'palm';   // the side of the hand, any time after a stylus was seen
  if (!s.drawMode || s.otherTouches > 0) return 'nav';
  if (s.setting === 'stylus') return 'nav';
  if (s.setting === 'finger') return 'draw';
  return penRecent ? 'nav' : 'draw';                              // auto: fingers draw again once the stylus has been away for a while
}
