// v1.8 — handwriting pad for "សួរ AI": a writing surface for a whole handwritten question.
// It reuses the v1.7 ink engine (every input sample, curves through the samples, pressure, the
// user's smoothing and palm-rejection settings). Nothing here talks to the network: writing,
// erasing, undo and clearing are free. The pad only produces an image when asked (toImage()).

import { StrokeShaper, applyNoteStyle, drawPieces, tracePath, classifyTouch, PALM_LEVELS } from './ink.js';
import { touches } from './annotations.js';

const INK = '#14284b';
const LINE_GAP = 56;                    // CSS px between the faint guide lines

export class HandwritingPad extends EventTarget {
  /**
   * @param host element that will contain the canvas
   * @param opts {pen():object (input.pen settings), finger():'auto'|'finger'|'stylus', sharedPen():{sincePen:number} }
   */
  constructor(host, opts) {
    super();
    this.host = host; this.o = opts;
    this.strokes = [];                  // [{pts:[{nx,ny,w?}], width}] coordinates in CSS px of the pad (not normalised: the pad can grow)
    this.undone = [];
    this.history = [];                  // undo steps: {type:'add', s} | {type:'erase', items:[{s, i}]} | {type:'clear', items}
    this.future = [];
    this.cur = null;
    this.erasing = false;
    this.penSeen = false; this.lastPen = -1e9;
    this.cv = document.createElement('canvas');
    this.cv.className = 'hw-canvas';
    host.appendChild(this.cv);
    const cv = this.cv;
    cv.addEventListener('pointerdown', (e) => this._down(e));
    cv.addEventListener('pointermove', (e) => this._move(e));
    cv.addEventListener('pointerup', (e) => this._up(e));
    cv.addEventListener('pointercancel', (e) => this._up(e, true));
    cv.addEventListener('touchstart', (e) => { if (this.cur || this._fingerDraws()) e.preventDefault(); }, { passive: false });
    cv.addEventListener('touchmove', (e) => { if (this.cur) e.preventDefault(); }, { passive: false });
    cv.addEventListener('contextmenu', (e) => e.preventDefault());
    this._ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => this.resize()) : null;
    if (this._ro) this._ro.observe(host);
    this.resize();
  }

  get isEmpty() { return this.strokes.length === 0; }
  get canUndo() { return this.history.length > 0; }
  get canRedo() { return this.future.length > 0; }
  setEraser(on) { this.erasing = !!on; this.cv.classList.toggle('erasing', this.erasing); }

  resize() {
    const r = this.host.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return;
    const d = Math.min(window.devicePixelRatio || 1, 3);
    const W = Math.round(r.width * d), H = Math.round(r.height * d);
    if (this.cv.width !== W || this.cv.height !== H) { this.cv.width = W; this.cv.height = H; }
    this.k = d; this.w = r.width; this.h = r.height;
    this.draw();
  }

  _fingerDraws() { return this.o.finger() !== 'stylus'; }
  _pt(e) { const r = this.rect; return { x: e.clientX - r.left, y: e.clientY - r.top }; }

  _down(e) {
    const now = performance.now();
    if (e.pointerType === 'pen') {
      this.penSeen = true; this.lastPen = now;
      if (this.cur && this.cur.touch) this.cur = null;                    // the hand landed first: the pen takes over
      // ink a finger left just before the pen arrived was the palm
      const last = this.strokes[this.strokes.length - 1];
      if (last && last.touch && now - last.t < 900 && this.o.finger() !== 'finger') { this.strokes.pop(); const hi = this.history.findIndex((h) => h.type === 'add' && h.s === last); if (hi >= 0) this.history.splice(hi, 1); }
    }
    if (this.cur) return;
    if (e.pointerType === 'touch') {
      const level = PALM_LEVELS[this.o.pen().palm] || PALM_LEVELS.normal;
      const k = classifyTouch({ width: e.width, height: e.height }, { setting: this.o.finger(), sincePen: this.penSeen ? now - this.lastPen : Infinity, penDown: false, level, drawMode: true, otherTouches: 0 });
      if (k !== 'draw') return;                                           // palm, or a finger while the stylus is in use: let the panel scroll
    } else if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    try { this.cv.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
    this.rect = this.cv.getBoundingClientRect();
    const pen = this.o.pen();
    const hwErase = e.pointerType === 'pen' && ((e.buttons & 32) || e.button === 5 || (pen.barrelErase && ((e.buttons & 2) || e.button === 2)));
    this.cur = {
      id: e.pointerId, touch: e.pointerType === 'touch', erase: this.erasing || hwErase, pts: [], t: now, maxSize: Math.max(e.width || 0, e.height || 0),
      shaper: new StrokeShaper({ type: this.erasing || hwErase ? 'plain' : 'pen', pointerType: e.pointerType, pressure: pen.pressure, smoothing: this.erasing || hwErase ? 0 : pen.smoothing, tilt: pen.tilt }),
      erased: [],
    };
    this._add(e);
    if (this.cur.erase) this._eraseAt(); 
    this.draw();
  }
  _add(e) {
    const q = this._pt(e);
    const p = this.cur.shaper.add({ x: q.x, y: q.y, pressure: e.pressure, tiltX: e.tiltX, tiltY: e.tiltY, altitudeAngle: e.altitudeAngle, t: e.timeStamp });
    if (!p) return;
    const pt = { nx: p.x, ny: p.y };
    if (p.w !== undefined) pt.w = p.w;
    this.cur.pts.push(pt);
  }
  _move(e) {
    if (e.pointerType === 'pen') { this.lastPen = performance.now(); this.penSeen = true; }
    const c = this.cur;
    if (!c || e.pointerId !== c.id) return;
    e.preventDefault();
    if (c.touch) {
      c.maxSize = Math.max(c.maxSize, e.width || 0, e.height || 0);
      const level = PALM_LEVELS[this.o.pen().palm] || PALM_LEVELS.normal;
      if (this.penSeen && this.o.finger() !== 'finger' && c.maxSize > level.maxContact * 1.6) { this.cur = null; this.draw(); return; }
    }
    const evs = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : null;
    if (evs && evs.length) for (const ce of evs) this._add(ce); else this._add(e);
    if (c.erase) this._eraseAt();
    this.draw();
  }
  _up(e, cancelled = false) {
    const c = this.cur;
    if (!c || e.pointerId !== c.id) return;
    if (e.pointerType === 'pen') this.lastPen = performance.now();
    this.cur = null;
    if (c.erase) {
      if (c.erased.length) { this.history.push({ type: 'erase', items: c.erased }); this.future = []; }
    } else if (!(cancelled && c.touch) && c.pts.length) {
      const fin = c.shaper.finish();
      if (fin) c.pts.push(fin.w !== undefined ? { nx: fin.x, ny: fin.y, w: fin.w } : { nx: fin.x, ny: fin.y });
      const s = { pts: c.pts, touch: c.touch, t: performance.now() };
      this.strokes.push(s);
      this.history.push({ type: 'add', s }); this.future = [];
    }
    this.draw();
    this._changed();
  }
  _eraseAt() {
    const c = this.cur;
    const tail = c.pts.slice(-2);
    const hit = this.strokes.filter((s) => touches(s.pts, tail, 1, 12));
    if (!hit.length) return;
    for (const s of hit) c.erased.push({ s, i: this.strokes.indexOf(s) });
    this.strokes = this.strokes.filter((s) => !hit.includes(s));
    this._changed();
  }

  undo() {
    const op = this.history.pop();
    if (!op) return;
    if (op.type === 'add') this.strokes = this.strokes.filter((s) => s !== op.s);
    else if (op.type === 'erase') for (const it of op.items.slice().reverse()) this.strokes.splice(Math.min(it.i, this.strokes.length), 0, it.s);
    else if (op.type === 'clear') this.strokes = op.items.slice();
    this.future.push(op);
    this.draw(); this._changed();
  }
  redo() {
    const op = this.future.pop();
    if (!op) return;
    if (op.type === 'add') this.strokes.push(op.s);
    else if (op.type === 'erase') this.strokes = this.strokes.filter((s) => !op.items.some((it) => it.s === s));
    else if (op.type === 'clear') this.strokes = [];
    this.history.push(op);
    this.draw(); this._changed();
  }
  /** Remove all handwriting (one undo step brings it back). */
  clear(forget = false) {
    if (!this.strokes.length && !forget) return;
    if (forget) { this.strokes = []; this.history = []; this.future = []; }
    else { this.history.push({ type: 'clear', items: this.strokes.slice() }); this.future = []; this.strokes = []; }
    this.draw(); this._changed();
  }
  _changed() { this.dispatchEvent(new CustomEvent('change')); }

  /** Lowest ink position in CSS px (so the pad can offer more room when the writing nears the bottom). */
  inkBottom() { let y = 0; for (const s of this.strokes) for (const p of s.pts) if (p.ny > y) y = p.ny; return y; }

  _stroke(ctx, s, k, color) {
    if (!s.pts.length) return;
    const style = { color, width: 0.0045, highlighter: false };
    // the pad is drawn in CSS-pixel coordinates scaled by k; baseWidth works on a nominal 620 px wide page
    const base = applyNoteStyle(ctx, style, 620 * k);
    if (s.pts.length === 1 || s.pts[0].w === undefined) { ctx.beginPath(); tracePath(ctx, s.pts, k, k); ctx.stroke(); } else drawPieces(ctx, s.pts, base, k, k, 0, s.pts.length - 2);
  }
  draw() {
    const ctx = this.cv.getContext('2d'), k = this.k || 1;
    ctx.clearRect(0, 0, this.cv.width, this.cv.height);
    // faint guide lines to write on
    ctx.strokeStyle = 'rgba(20, 40, 75, 0.13)'; ctx.lineWidth = Math.max(1, k);
    ctx.beginPath();
    for (let y = LINE_GAP; y < (this.h || 0); y += LINE_GAP) { ctx.moveTo(10 * k, Math.round(y * k) + 0.5); ctx.lineTo(((this.w || 0) - 10) * k, Math.round(y * k) + 0.5); }
    ctx.stroke();
    for (const s of this.strokes) this._stroke(ctx, s, k, INK);
    const c = this.cur;
    if (c && !c.erase) this._stroke(ctx, c, k, INK);
    if (c && c.erase && c.pts.length) { const p = c.pts[c.pts.length - 1]; ctx.globalAlpha = 0.9; ctx.strokeStyle = '#7a8699'; ctx.lineWidth = Math.max(1.5, k * 1.2); ctx.beginPath(); ctx.arc(p.nx * k, p.ny * k, 12 * k, 0, Math.PI * 2); ctx.stroke(); }
    ctx.globalAlpha = 1;
  }

  /**
   * The handwriting as a JPEG (dark ink on white, cropped to the ink with a margin, at most `maxSide` px).
   * @returns {{data:string (base64, no prefix), width:number, height:number, url:string}|null}
   */
  toImage(maxSide = 1500) {
    if (!this.strokes.length) return null;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const s of this.strokes) for (const p of s.pts) { if (p.nx < x0) x0 = p.nx; if (p.nx > x1) x1 = p.nx; if (p.ny < y0) y0 = p.ny; if (p.ny > y1) y1 = p.ny; }
    const pad = 22;
    x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 += pad; y1 += pad;
    const w = Math.max(40, x1 - x0), h = Math.max(40, y1 - y0);
    // handwriting is read best at about 2 px per CSS px; never larger than maxSide
    const k = Math.min(2, maxSide / Math.max(w, h));
    const c = document.createElement('canvas');
    c.width = Math.max(16, Math.round(w * k)); c.height = Math.max(16, Math.round(h * k));
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    ctx.translate(-x0 * k, -y0 * k);
    for (const s of this.strokes) this._stroke(ctx, s, k, '#0b1730');
    const url = c.toDataURL('image/jpeg', 0.82);
    // a small copy to show (and keep) in the conversation; the full image is only used for the request
    const tk = Math.min(1, 520 / c.width, 360 / c.height);
    const tc = document.createElement('canvas');
    tc.width = Math.max(8, Math.round(c.width * tk)); tc.height = Math.max(8, Math.round(c.height * tk));
    tc.getContext('2d').drawImage(c, 0, 0, tc.width, tc.height);
    return { data: url.slice(url.indexOf(',') + 1), width: c.width, height: c.height, url, thumb: tc.toDataURL('image/jpeg', 0.6) };
  }
  /** Stroke data for the browser's own handwriting recogniser, where one exists. */
  toRecognizerStrokes() { return this.strokes.map((s) => s.pts.map((p, i) => ({ x: p.nx, y: p.ny, t: i * 8 }))); }
}

/**
 * On-device handwriting recognition, where the browser offers it for the wanted language
 * (the Handwriting Recognition API exists in some Chromium builds). Returns null when it is not
 * available — which is the normal case for Khmer today; the caller then uses the AI reading.
 */
export async function localRecognizer(lang = 'km') {
  try {
    if (!navigator.createHandwritingRecognizer || !navigator.queryHandwritingRecognizer) return null;
    const q = await navigator.queryHandwritingRecognizer({ languages: [lang] });
    if (!q) return null;
    return await navigator.createHandwritingRecognizer({ languages: [lang] });
  } catch (_) { return null; }
}
export async function recognizeLocally(rec, strokes) {
  const drawing = rec.startDrawing({ recognitionType: 'text', inputType: 'stylus' });
  for (const s of strokes) { const st = new window.HandwritingStroke(); for (const p of s) st.addPoint(p); drawing.addStroke(st); }
  const preds = await drawing.getPrediction();
  drawing.clear();
  return preds && preds[0] ? preds[0].text : '';
}
