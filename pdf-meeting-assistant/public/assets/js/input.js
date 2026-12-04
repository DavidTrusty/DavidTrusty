// Pointer input: drawing with finger or stylus (AI Pen, Compare and Note Pen modes),
// finger pan with inertia, two-finger pinch-zoom, palm rejection,
// multi-stroke grouping, and ink / annotation rendering.
//
// Input settings (v1.3):
//   'auto'   — one finger draws and the stylus draws; while a stylus is being
//              used (or hovering), touches are treated as a resting palm.
//              Finger drawing comes back by itself a while after the stylus
//              stops — it is never switched off permanently.
//   'finger' — one finger always draws (stylus too).
//   'stylus' — only the stylus draws; fingers scroll and zoom.
// In every setting two fingers scroll and pinch-zoom, and Scroll mode never draws.
//
// v1.7 drawing engine (see ink.js):
//   * every input sample is used (coalesced events), strokes are drawn as smooth curves;
//   * while writing, only the new piece of the stroke is drawn — the page is not redrawn, and
//     finishing a stroke no longer redraws every annotation (cached annotation layer);
//   * the newest, still-changing tip of the stroke (and the browser's predicted points, where
//     offered) lives on a small separate "wet" canvas;
//   * pressure / tilt / speed shape the line width for the pens that use it;
//   * AI-Pen strokes are passed to gesture recognition exactly as drawn (never smoothed).

import { applyNoteStyle, drawPieces, drawStroke, tracePath, strokeBox, boxesTouch, StrokeShaper, classifyTouch, PALM_LEVELS } from './ink.js';

const INTERACTIVE = 'button, a, input, label, select, textarea, .empty-card, .cmp-bar, .note-palette, .pen-float, .sel-confirm';
const TIP_CSS = 200;               // side of the pen-tip overlay in CSS pixels
const CACHE_MIN = 24;             // pages with at least this many handwritten strokes get a cached layer
const RETRACT_MS = 900;           // a finger stroke finished this shortly before the stylus lands was the palm

export function isIOS() {
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

/** Phone-sized touch device (layout only — never used to decide whether fingers draw). */
export function detectPhone() {
  if (/iPhone|iPod/.test(navigator.userAgent)) return true;
  const touch = (navigator.maxTouchPoints || 0) > 0 || (window.matchMedia && matchMedia('(any-pointer: coarse)').matches);
  return !!touch && Math.min(screen.width, screen.height) < 600;
}

const TONE_A = { fill: 'rgba(37, 99, 235, 0.20)', line: 'rgba(29, 78, 216, 0.85)', solid: '#1d4ed8' };
const TONE_B = { fill: 'rgba(220, 38, 38, 0.18)', line: 'rgba(200, 30, 30, 0.85)', solid: '#c81e1e' };
export const DRAW_MODES = ['pen', 'note', 'compare'];
export const DEFAULT_PEN = { smoothing: 0.12, pressure: 0.6, tilt: false, palm: 'normal', delay: 650, prediction: true, lowLatency: false, eraser: 'stroke', barrelErase: true };

export class InputController extends EventTarget {
  constructor(viewer) {
    super();
    this.viewer = viewer;
    this.el = viewer.viewerEl;
    this.mode = 'pen';            // 'pen' (AI Pen) | 'compare' | 'note' (Note Pen) | 'scroll'
    this.fingerSetting = 'auto';  // 'auto' | 'finger' | 'stylus'
    this.pen = { ...DEFAULT_PEN };
    this.isPhone = detectPhone();
    this.enabled = true;
    this.touches = new Map();     // pointerId -> {x,y}
    this.stroke = null;           // active stroke
    this.pending = [];            // AI-pen strokes waiting for the completion timer
    this.pendingPage = -1;
    this.timer = 0;
    this.lastPenTime = -1e9;      // last stylus contact OR hover
    this.penSeen = false;
    this.penDown = false;
    this.pan = null;
    this.inertia = 0;
    this.pinch = null;
    this.selectionsProvider = () => [];
    this.annotationsProvider = () => [];   // Note-pen strokes for a page
    this.noteStyle = { color: '#14284b', width: 0.0035, highlighter: false, eraser: false, pen: 'pen' };
    this.searchHighlight = null;   // {page, rectsN} from a tapped search result
    this.seq = 1;
    this.lastTouchNote = null;     // {token, t} finger-drawn note stroke that may turn out to be the palm
    this.stats = { palmIgnored: 0, palmRetracted: 0, penPreempted: 0 };
    // what this device / browser actually reports (shown in the pen settings, never assumed)
    this.caps = { pen: false, pressure: false, tilt: false, hover: false, eraserEnd: false, barrelButton: false, coalesced: typeof PointerEvent !== 'undefined' && 'getCoalescedEvents' in PointerEvent.prototype, predicted: typeof PointerEvent !== 'undefined' && 'getPredictedEvents' in PointerEvent.prototype, rawUpdate: 'onpointerrawupdate' in window };
    this._ink = null;
    this.inkCap = 3;              // upper limit for ink resolution; lowered automatically on slow devices
    this._f = { avg: 0, n: 0, raf: 0 };

    const el = this.el;
    el.addEventListener('pointerdown', (e) => this._down(e));
    el.addEventListener('pointermove', (e) => this._move(e));
    el.addEventListener('pointerup', (e) => this._up(e));
    el.addEventListener('pointercancel', (e) => this._up(e, true));
    el.addEventListener('lostpointercapture', (e) => { if (this.stroke && this.stroke.pointerId === e.pointerId) this._up(e); });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    // A hovering stylus counts as "the stylus is in use" (palm rejection) even before it touches.
    for (const t of ['pointerover', 'pointerenter']) el.addEventListener(t, (e) => { if (e.pointerType === 'pen') this._penSeen(e, true); });
    el.addEventListener('pointerleave', (e) => { if (e.pointerType === 'pen') this._hover(null); });
    if (this.caps.rawUpdate) el.addEventListener('pointerrawupdate', (e) => { if (this.pen.lowLatency && this.stroke && e.pointerId === this.stroke.pointerId) { this.stroke.raw = true; this._strokeMove(e); } });
    // Stop the browser from scrolling/zooming natively (Android Chrome, Samsung Internet, iOS Safari).
    // Taps on controls inside the document area (Back, empty-screen upload…) must stay clicks.
    const onControl = (e) => !!(e.target && e.target.closest && e.target.closest(INTERACTIVE));
    el.addEventListener('touchstart', (e) => { if (onControl(e) && !this.stroke && e.touches.length === 1) return; if (this.stroke || e.touches.length > 1 || this._drawMode()) e.preventDefault(); }, { passive: false });
    el.addEventListener('touchmove', (e) => { if (onControl(e) && !this.stroke) return; e.preventDefault(); }, { passive: false });
    // iOS Safari ignores user-scalable=no; stop its native page pinch-zoom.
    for (const g of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(g, (e) => e.preventDefault(), { passive: false });
    el.addEventListener('wheel', (e) => {
      if (e.ctrlKey) { e.preventDefault(); this.viewer.zoomBy(Math.exp(-e.deltaY / 300), e.clientX, e.clientY); }
    }, { passive: false });
    viewer.addEventListener('layout', () => this.redrawAll());
    viewer.addEventListener('rendered', (e) => this.redrawPage(e.detail.index));
    viewer.addEventListener('near', (e) => this.redrawPage(e.detail.index));   // ink does not wait for the page image
  }

  _drawMode() { return DRAW_MODES.includes(this.mode); }
  _level() { return PALM_LEVELS[this.pen.palm] || PALM_LEVELS.normal; }
  _sincePen() { return this.penSeen ? performance.now() - this.lastPenTime : Infinity; }

  /** Does a single finger draw right now (in a drawing mode)? */
  get fingerDraw() {
    if (this.fingerSetting === 'stylus') return false;
    if (this.fingerSetting === 'finger') return true;
    // auto: fingers draw unless a stylus is being used (they come back after a short while).
    return !(this.penDown || this._sincePen() < this._level().navOnlyMs);
  }

  _penActive() { return this.penDown || this._sincePen() < this._level().graceMs; }

  setMode(mode) {
    const changed = mode !== this.mode;
    this.mode = mode;
    this.el.classList.toggle('mode-compare', mode === 'compare');
    this.el.classList.toggle('mode-pen', mode === 'pen');
    this.el.classList.toggle('mode-note', mode === 'note');
    this.el.classList.toggle('mode-scroll', mode === 'scroll');
    if ((mode !== 'pen' && mode !== 'compare') || changed) this.cancelPending();
    if (mode !== 'note') this._hover(null);
  }

  /** The app's colours changed (light / dark): re-read the ink colour once. */
  themeChanged() { this._ink = null; this.redrawAll(); }

  // ------------------------------------------------------------ stylus presence, hover, capabilities
  _penSeen(e, hoverOnly = false) {
    this.penSeen = true; this.caps.pen = true;
    this.lastPenTime = performance.now();
    if (hoverOnly) this.caps.hover = true;
    if (e.pressure > 0 && e.pressure !== 0.5 && e.pressure !== 1) this.caps.pressure = true;
    if (e.tiltX || e.tiltY || (typeof e.altitudeAngle === 'number' && e.altitudeAngle > 0 && e.altitudeAngle < 1.55)) this.caps.tilt = true;
    if (e.buttons & 32 || e.button === 5) this.caps.eraserEnd = true;
    if (e.buttons & 2 || e.button === 2) this.caps.barrelButton = true;
  }
  /** Small ring under a hovering stylus (Note Pen): shows where and how thick the ink will be. */
  _hover(e) {
    let ring = this._ring;
    if (!e || this.mode !== 'note' || this.stroke) { if (ring) ring.hidden = true; return; }
    if (!ring) { ring = this._ring = document.createElement('div'); ring.className = 'pen-hover'; ring.hidden = true; this.el.appendChild(ring); }
    const hit = this.viewer.pageAt(e.clientX, e.clientY, false);
    if (!hit) { ring.hidden = true; return; }
    const pr = this.viewer.pages[hit.index].el.getBoundingClientRect();
    const st = this.noteStyle;
    const d = st.eraser ? Math.max(14, pr.width * 0.024) : Math.max(4, (st.width || 0.0035) * pr.width * (st.highlighter ? 4 : 1));
    const r = this.el.getBoundingClientRect();
    ring.style.width = ring.style.height = d + 'px';
    ring.style.left = (e.clientX - r.left + this.el.scrollLeft - d / 2) + 'px';
    ring.style.top = (e.clientY - r.top + this.el.scrollTop - d / 2) + 'px';
    ring.style.borderColor = st.eraser ? '#7a8699' : st.color;
    ring.hidden = false;
  }

  // ------------------------------------------------------------ routing
  /** 'draw' | 'nav' | 'palm' for a pointer that has just landed. */
  _classify(e) {
    if (!this.enabled || !this.viewer.pages.length) return e.pointerType === 'pen' ? 'none' : 'nav';
    if (e.pointerType === 'pen') return this._drawMode() ? 'draw' : 'nav';
    if (e.pointerType === 'mouse') return e.button !== 0 ? 'none' : (this._drawMode() ? 'draw' : 'nav');
    return classifyTouch({ width: e.width, height: e.height }, { setting: this.fingerSetting, sincePen: this._sincePen(), penDown: this.penDown, level: this._level(), drawMode: this._drawMode(), otherTouches: this.touches.size });
  }

  _down(e) {
    // Buttons inside the document area (Back, the empty-screen upload button) get their tap.
    if (e.target && e.target.closest && e.target.closest(INTERACTIVE)) return;
    this._stopInertia();
    const now = performance.now();
    if (e.pointerType === 'pen') {
      this._penSeen(e);
      this._hover(null);
      // The hand often lands a moment before the pen. Whatever a finger was doing is the palm:
      if (this.stroke && this.stroke.pointerType === 'touch') { this.stats.penPreempted++; this._discardStroke(); }
      if (this.fingerSetting !== 'finger') this._retractPalmInk(now);
      this.pan = null; this.touches.clear();
      if (this.pinch) { this.pinch = null; this.viewer.endPinch(); }
    }
    if (this.stroke) {
      // A second finger while finger-drawing → it was a pan/pinch, not a stroke.
      if (e.pointerType === 'touch' && this.stroke.pointerType === 'touch') {
        const first = this.stroke;
        this._discardStroke();
        this.touches.set(first.pointerId, { x: first.lastX, y: first.lastY });
      } else {
        if (e.pointerType === 'touch') this.stats.palmIgnored++;    // a contact while the stylus is writing: the hand
        return;
      }
    }
    const kindOf = this._classify(e);
    if (kindOf === 'palm') { this.stats.palmIgnored++; return; }       // resting hand: no ink, no scrolling, no zoom
    if (kindOf === 'none') return;
    if (kindOf === 'draw') {
      const hit = this.viewer.pageAt(e.clientX, e.clientY, false);
      // v1.5: a finger that lands OUTSIDE every page (grey margin, below the last page) cannot draw —
      // it scrolls / pinch-zooms instead of being ignored.
      if (hit || e.pointerType !== 'touch') {
        e.preventDefault();
        if (!hit) return;
        this._startStroke(e, hit);
        return;
      }
    }
    // Navigation pointers.
    if (e.pointerType === 'pen' && this._drawMode()) return;
    this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try { this.el.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
    if (this.touches.size === 1) {
      // While a stylus is around, a finger must really move before the page scrolls (a resting hand wobbles).
      const slop = e.pointerType === 'touch' && this._sincePen() < this._level().navOnlyMs ? this._level().slop : 0;
      this.pan = { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, slop, samples: [{ x: e.clientX, y: e.clientY, t: now }] };
    } else if (this.touches.size === 2) {
      this.pan = null;
      const [a, b] = [...this.touches.values()];
      this.pinch = { d0: Math.hypot(a.x - b.x, a.y - b.y) || 1 };
      this.viewer.beginPinch((a.x + b.x) / 2, (a.y + b.y) / 2);
    }
  }

  _startStroke(e, hit) {
    const pen = e.pointerType === 'pen';
    // Hardware eraser: the eraser end of a stylus (buttons 32) or its side button held while writing (buttons 2).
    const hwErase = pen && this.mode === 'note' && ((e.buttons & 32) || e.button === 5 || (this.pen.barrelErase && ((e.buttons & 2) || e.button === 2)));
    const kind = this.mode === 'note' ? (this.noteStyle.eraser || hwErase ? 'erase' : 'note') : 'ai';
    if (kind === 'ai' && this.pending.length && hit.index !== this.pendingPage) this._flush();
    if (kind === 'ai') clearTimeout(this.timer);
    try { this.el.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
    const page = this.viewer.pages[hit.index];
    const style = { ...this.noteStyle };
    const shaped = kind === 'note' && !style.highlighter && (style.pen === 'pen' || style.pen === 'fountain');
    const st = this.stroke = {
      page: hit.index, pts: [], pointerId: e.pointerId, pointerType: e.pointerType, lastX: e.clientX, lastY: e.clientY, t0: performance.now(), kind, style,
      rect: page.el.getBoundingClientRect(), drawn: -1, dirty: null, byTouch: e.pointerType === 'touch', token: this.seq++, maxSize: Math.max(e.width || 0, e.height || 0),
      // AI-Pen / Compare strokes go to gesture recognition exactly as drawn: no smoothing, no shaping.
      shaper: new StrokeShaper({ type: shaped ? style.pen : 'plain', pointerType: e.pointerType, pressure: this.pen.pressure, smoothing: kind === 'note' ? this.pen.smoothing : 0, tilt: this.pen.tilt }),
    };
    if (pen) this.penDown = true;
    this._frameWatch();
    this._addSample(st, e);
    if (kind === 'erase') { this.dispatchEvent(new CustomEvent('erasestart', { detail: { page: st.page } })); this._eraseStep(st); }
    this._drawLive(st, null);
    this.dispatchEvent(new CustomEvent('strokestart', { detail: { kind } }));
  }

  _addSample(st, e) {
    const r = st.rect;
    const p = st.shaper.add({ x: e.clientX, y: e.clientY, pressure: e.pressure, tiltX: e.tiltX, tiltY: e.tiltY, altitudeAngle: e.altitudeAngle, t: e.timeStamp });
    if (!p) return false;
    const q = { nx: (p.x - r.left) / r.width, ny: (p.y - r.top) / r.height };
    if (p.w !== undefined) q.w = p.w;
    st.pts.push(q);
    return true;
  }

  _move(e) {
    if (e.pointerType === 'pen') {
      this._penSeen(e, !this.stroke && e.buttons === 0);
      if (!this.stroke && e.buttons === 0) this._hover(e);
    }
    if (this.stroke && e.pointerId === this.stroke.pointerId) {
      e.preventDefault();
      if (!this.stroke.raw) this._strokeMove(e);   // with low-latency input the raw updates already did the work
      return;
    }
    const t = this.touches.get(e.pointerId);
    if (!t) return;
    t.x = e.clientX; t.y = e.clientY;
    if (this.pinch && this.touches.size >= 2) {
      const [a, b] = [...this.touches.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      this.viewer.updatePinch(d / this.pinch.d0, (a.x + b.x) / 2, (a.y + b.y) / 2);
    } else if (this.pan) {
      if (this.pan.slop) {
        if (Math.hypot(e.clientX - this.pan.x0, e.clientY - this.pan.y0) < this.pan.slop) return;
        this.pan.slop = 0; this.pan.x = e.clientX; this.pan.y = e.clientY;
      }
      const dx = e.clientX - this.pan.x, dy = e.clientY - this.pan.y;
      this.el.scrollLeft -= dx;
      this.el.scrollTop -= dy;
      this.pan.x = e.clientX; this.pan.y = e.clientY;
      const now = performance.now();
      this.pan.samples.push({ x: e.clientX, y: e.clientY, t: now });
      while (this.pan.samples.length > 2 && now - this.pan.samples[0].t > 100) this.pan.samples.shift();
    }
  }

  /** New input for the stroke being drawn: take every sample, draw only what is new. */
  _strokeMove(e) {
    const st = this.stroke;
    st.lastX = e.clientX; st.lastY = e.clientY;
    if (st.byTouch) {
      // a "finger" that keeps growing while a stylus is in use is the side of the hand
      st.maxSize = Math.max(st.maxSize, e.width || 0, e.height || 0);
      if (this.penSeen && this.fingerSetting !== 'finger' && st.maxSize > this._level().maxContact * 1.6) { this.stats.palmIgnored++; this._discardStroke(); return; }
    }
    const evs = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : null;
    const before = st.pts.length;
    if (evs && evs.length) for (const ce of evs) this._addSample(st, ce); else this._addSample(st, e);
    if (st.pts.length === before) return;
    if (st.kind === 'erase') this._eraseStep(st);
    let predicted = null;
    if (this.pen.prediction && st.kind !== 'erase' && typeof e.getPredictedEvents === 'function') {
      const pe = e.getPredictedEvents();
      if (pe && pe.length) predicted = pe.slice(0, 3).map((q) => ({ nx: (q.clientX - st.rect.left) / st.rect.width, ny: (q.clientY - st.rect.top) / st.rect.height }));
    }
    this._drawLive(st, predicted);
  }

  _eraseStep(st) {
    const n = st.pts.length;
    const from = Math.max(0, (st.erased || 0) - 1);
    if (n - from < 1) return;
    st.erased = n;
    this.dispatchEvent(new CustomEvent('erase', { detail: { page: st.page, pts: st.pts.slice(from), mode: this.pen.eraser } }));
  }

  _up(e, cancelled = false) {
    if (this.stroke && e.pointerId === this.stroke.pointerId) {
      if (e.pointerType === 'pen') { this.lastPenTime = performance.now(); this.penDown = false; }
      const s = this.stroke;
      this.stroke = null;
      this.dispatchEvent(new CustomEvent('strokeend'));
      this._clearWet(s);
      // a cancelled finger stroke was taken over by the browser or the system (palm, edge gesture): never keep it
      if (cancelled && (s.byTouch || s.pts.length < 3)) { this.redrawPage(s.page); if (s.kind === 'erase') this.dispatchEvent(new CustomEvent('eraseend', { detail: { page: s.page } })); return; }
      const fin = s.shaper.finish();
      if (fin) { const q = { nx: (fin.x - s.rect.left) / s.rect.width, ny: (fin.y - s.rect.top) / s.rect.height }; if (fin.w !== undefined) q.w = fin.w; s.pts.push(q); }
      if (s.kind === 'erase') { this.dispatchEvent(new CustomEvent('eraseend', { detail: { page: s.page } })); this.redrawPage(s.page); return; }
      if (s.kind === 'note') {
        if (s.byTouch) this.lastTouchNote = { token: s.token, t: performance.now() };
        this.dispatchEvent(new CustomEvent('annotation', { detail: { page: s.page, pts: s.pts, style: s.style, token: s.token, byTouch: s.byTouch } }));
        this.redrawPage(s.page);
        return;
      }
      this.pending.push({ page: s.page, pts: s.pts, byTouch: s.byTouch, t: performance.now() });
      this.pendingPage = s.page;
      // keep the mark on screen without redrawing the page
      const page = this.viewer.pages[s.page];
      if (page && (page.near || page.canvas)) { const { ctx, W, H } = this._ensureInk(page); this._strokeStyle(ctx, W, false); if (this.mode === 'compare') ctx.strokeStyle = (this.compareTone === 'b' ? TONE_B : TONE_A).solid; ctx.beginPath(); tracePath(ctx, s.pts, W, H); ctx.stroke(); }
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this._flush(), this.pen.delay || 650);
      return;
    }
    if (!this.touches.has(e.pointerId)) return;
    this.touches.delete(e.pointerId);
    if (this.pinch && this.touches.size < 2) {
      this.pinch = null;
      this.viewer.endPinch();
      // Remaining finger continues as a pan.
      const rest = [...this.touches.values()][0];
      this.pan = rest ? { x: rest.x, y: rest.y, slop: 0, samples: [{ x: rest.x, y: rest.y, t: performance.now() }] } : null;
      return;
    }
    if (this.pan && this.touches.size === 0) {
      const s = this.pan.samples;
      const moved = !this.pan.slop;
      this.pan = null;
      if (moved && s.length >= 2 && !cancelled) {
        const a = s[0], b = s[s.length - 1];
        const dt = Math.max(1, b.t - a.t);
        if (performance.now() - b.t < 80) this._startInertia(-(b.x - a.x) / dt, -(b.y - a.y) / dt);
      }
    }
  }

  /**
   * While a stroke is drawn, watch how long the browser needs per frame. A device that cannot keep up
   * at full ink resolution (older tablets) gets a lower one for the rest of the session: slightly
   * softer ink, but smooth writing. Never changed in the middle of a stroke.
   */
  _frameWatch() {
    const f = this._f;
    if (f.raf) return;
    let last = 0;
    const tick = (now) => {
      if (!this.stroke) { f.raf = 0; this._frameVerdict(); return; }
      if (last) { const d = now - last; if (d < 400) { f.avg = f.n ? f.avg + (d - f.avg) * 0.08 : d; f.n++; } }
      last = now;
      f.raf = requestAnimationFrame(tick);
    };
    f.raf = requestAnimationFrame(tick);
  }
  _frameVerdict() {
    const f = this._f;
    if (f.n < 45) return;                                   // not enough writing observed yet
    const slow = f.avg > 28;
    f.n = 0; f.avg = 0;
    const cur = Math.min(window.devicePixelRatio || 1, 3, this.inkCap);
    if (!slow || cur <= 1.5) return;
    this.inkCap = Math.max(1.5, cur - 0.5);
    this.stats.inkScaleDrops = (this.stats.inkScaleDrops || 0) + 1;
    this.redrawAll();
  }

  /** The stylus has just landed: ink a finger left a moment ago (in Automatic / Stylus-only) was the resting hand. */
  _retractPalmInk(now) {
    const touchPending = this.pending.filter((p) => p.byTouch && now - p.t < RETRACT_MS * 1.6);
    if (touchPending.length) {
      const pages = new Set(touchPending.map((p) => p.page));
      this.pending = this.pending.filter((p) => !touchPending.includes(p));
      if (!this.pending.length) clearTimeout(this.timer);
      this.stats.palmRetracted += touchPending.length;
      pages.forEach((p) => this.redrawPage(p));
    }
    if (this.lastTouchNote && now - this.lastTouchNote.t < RETRACT_MS) {
      this.stats.palmRetracted++;
      this.dispatchEvent(new CustomEvent('retract', { detail: { token: this.lastTouchNote.token } }));
    }
    this.lastTouchNote = null;
  }

  _startInertia(vx, vy) {
    if (Math.hypot(vx, vy) < 0.25) return;
    let last = performance.now();
    const step = (now) => {
      const dt = now - last; last = now;
      this.el.scrollLeft += vx * dt;
      this.el.scrollTop += vy * dt;
      const decay = Math.pow(0.94, dt / 16);
      vx *= decay; vy *= decay;
      if (Math.hypot(vx, vy) > 0.02) this.inertia = requestAnimationFrame(step);
      else this.inertia = 0;
    };
    this.inertia = requestAnimationFrame(step);
  }

  _stopInertia() { if (this.inertia) { cancelAnimationFrame(this.inertia); this.inertia = 0; } }

  _discardStroke() {
    const s = this.stroke;
    this.stroke = null;
    if (!s) return;
    this.dispatchEvent(new CustomEvent('strokeend'));
    if (s.pointerType === 'pen') this.penDown = false;
    this._clearWet(s);
    if (s.kind === 'erase') this.dispatchEvent(new CustomEvent('eraseend', { detail: { page: s.page } }));
    this.redrawPage(s.page);
  }

  _flush() {
    clearTimeout(this.timer);
    if (!this.pending.length) return;
    const strokes = this.pending;
    this.pending = [];
    this.dispatchEvent(new CustomEvent('gesture', { detail: { page: strokes[0].page, strokes, mode: this.mode, byTouch: strokes.every((s) => s.byTouch) } }));
  }

  /** Cancel strokes that are waiting for the completion interval. */
  cancelPending() {
    clearTimeout(this.timer);
    const pages = new Set(this.pending.map((s) => s.page));
    this.pending = [];
    if (this.stroke) { pages.add(this.stroke.page); const s = this.stroke; this.stroke = null; this.dispatchEvent(new CustomEvent('strokeend')); if (s.pointerType === 'pen') this.penDown = false; this._clearWet(s); if (s.kind === 'erase') this.dispatchEvent(new CustomEvent('eraseend', { detail: { page: s.page } })); }
    pages.forEach((p) => this.redrawPage(p));
  }

  // ------------------------------------------------------------ ink drawing
  _inkSize(page) {
    // v1.7: full resolution on 2.5×–3× screens (was capped at 2×) — unless this device proved too slow for it (see _frameWatch)
    const dpr = Math.min(window.devicePixelRatio || 1, 3, this.inkCap);
    const w = Math.round(page.el.clientWidth * dpr), h = Math.round(page.el.clientHeight * dpr);
    // Cap ink canvas memory at high zoom.
    const cap = isIOS() ? 3_000_000 : 6_000_000;
    let k = 1;
    if (w * h > cap) k = Math.sqrt(cap / (w * h));
    return { W: Math.max(1, Math.round(w * k)), H: Math.max(1, Math.round(h * k)) };
  }
  _ensureInk(page) {
    const { W, H } = this._inkSize(page);
    if (page.ink.width !== W || page.ink.height !== H) { page.ink.width = W; page.ink.height = H; }
    return { ctx: page.ink.getContext('2d'), W, H };
  }
  /** The small overlay that holds only the newest, still-changing part of the stroke being drawn. */
  _ensureWet(page) {
    const { W, H } = this._inkSize(page);
    const low = !!this.pen.lowLatency;
    if (page.wet && page.wetLow !== low) { page.wet.remove(); page.wet = null; }
    if (!page.wet) {
      page.wet = document.createElement('canvas');
      page.wet.className = 'ink wet';
      page.wetLow = low;
      page.ink.after(page.wet);
      // "desynchronized" lets some browsers show the canvas with less delay; it is only a hint
      page.wetCtx = page.wet.getContext('2d', low ? { desynchronized: true } : undefined);
    }
    if (page.wet.width !== W || page.wet.height !== H) { page.wet.width = W; page.wet.height = H; }
    return { ctx: page.wetCtx, W, H };
  }
  /**
   * A small canvas that follows the pen tip. For handwriting only the newest segment changes from
   * event to event, so only this little surface (not a page-sized one) is updated and moved.
   */
  _ensureTip(page) {
    const { W } = this._inkSize(page);
    const k = W / Math.max(1, page.el.clientWidth);           // canvas pixels per CSS pixel
    const size = Math.round(TIP_CSS * k);
    if (!page.tip) {
      page.tip = document.createElement('canvas');
      page.tip.className = 'ink tip';
      page.tip.style.width = page.tip.style.height = TIP_CSS + 'px';
      page.ink.after(page.tip);
      page.tipCtx = page.tip.getContext('2d', this.pen.lowLatency ? { desynchronized: true } : undefined);
    }
    if (page.tip.width !== size) { page.tip.width = size; page.tip.height = size; }
    return { ctx: page.tipCtx, k, size };
  }
  _clearWet(st) {
    const page = this.viewer.pages[st.page];
    if (page && page.tip && st.tipUsed) { page.tipCtx.clearRect(0, 0, page.tip.width, page.tip.height); page.tip.style.display = 'none'; }
    if (!page || !page.wet) return;
    if (st.dirty) page.wetCtx.clearRect(st.dirty.x, st.dirty.y, st.dirty.w, st.dirty.h);
    st.dirty = null;
    // the overlay is only needed while writing on this page; give its memory back afterwards
    if (this._wetPage !== undefined && this._wetPage !== st.page) { const old = this.viewer.pages[this._wetPage]; if (old && old.wet) { old.wet.width = 0; old.wet.height = 0; } }
    this._wetPage = st.page;
  }

  _inkColor() {
    if (!this._ink) this._ink = getComputedStyle(document.documentElement).getPropertyValue('--ink').trim() || 'rgba(30,58,110,.85)';
    return this._ink;
  }
  _strokeStyle(ctx, W, settled) {
    ctx.globalAlpha = 1;
    ctx.strokeStyle = settled ? 'rgba(30, 58, 110, 0.45)' : this._inkColor();
    ctx.lineWidth = Math.max(2, W / 260);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
  }

  /** Round "A" / "B" label at the top-left corner of a compared passage. */
  _badge(ctx, W, H, r, letter, color) {
    const rad = Math.max(9, Math.min(16, W / 52));
    const cx = Math.max(rad + 1, r.x0 * W - rad * 0.2), cy = Math.max(rad + 1, r.y0 * H - rad * 0.2);
    ctx.save();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(cx, cy, rad, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = Math.max(1.5, rad / 6); ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.font = `700 ${Math.round(rad * 1.25)}px system-ui, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(letter, cx, cy + rad * 0.06);
    ctx.restore();
  }

  _path(ctx, pts, W, H) {
    if (!pts.length) return;
    ctx.beginPath();
    tracePath(ctx, pts, W, H);
    ctx.stroke();
  }

  /** Draw what is new of the stroke in progress. Nothing else on the page is touched. */
  _drawLive(st, predicted) {
    const page = this.viewer.pages[st.page];
    if (!page) return;
    const n = st.pts.length;
    if (!n) return;
    if (st.kind === 'note' && !st.style.highlighter) { this._drawLivePen(st, page, predicted); return; }
    const wet = this._ensureWet(page);
    const { ctx: wctx, W, H } = wet;
    if (st.dirty) wctx.clearRect(st.dirty.x, st.dirty.y, st.dirty.w, st.dirty.h);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, pad = 4;
    const grow = (p) => { const x = p.nx * W, y = p.ny * H; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; };
    if (st.kind === 'erase') {
      // the eraser shows as a ring where it is; what it removes disappears as it moves
      const p = st.pts[n - 1], rad = Math.max(7, W * (this.pen.eraser === 'precise' ? 0.008 : 0.012));
      wctx.globalAlpha = 0.9; wctx.strokeStyle = '#7a8699'; wctx.lineWidth = Math.max(1.5, W / 700); wctx.setLineDash([]);
      wctx.beginPath(); wctx.arc(p.nx * W, p.ny * H, rad, 0, Math.PI * 2); wctx.stroke();
      grow(p); pad = rad + 4;
    } else {
      // AI Pen, Compare, highlighter: one even, translucent line — redrawn on the overlay only
      if (st.kind === 'note') applyNoteStyle(wctx, st.style, W);
      else { this._strokeStyle(wctx, W, false); if (this.mode === 'compare') wctx.strokeStyle = (this.compareTone === 'b' ? TONE_B : TONE_A).solid; }
      wctx.beginPath();
      tracePath(wctx, st.pts, W, H);
      if (!st.box) st.box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity, n: 0 };
      for (let i = st.box.n; i < n; i++) { const p = st.pts[i]; if (p.nx < st.box.x0) st.box.x0 = p.nx; if (p.nx > st.box.x1) st.box.x1 = p.nx; if (p.ny < st.box.y0) st.box.y0 = p.ny; if (p.ny > st.box.y1) st.box.y1 = p.ny; }
      st.box.n = n;
      x0 = st.box.x0 * W; x1 = st.box.x1 * W; y0 = st.box.y0 * H; y1 = st.box.y1 * H;
      if (predicted) for (const p of predicted) { wctx.lineTo(p.nx * W, p.ny * H); grow(p); }
      wctx.stroke();
      pad = wctx.lineWidth + 4;
    }
    wctx.globalAlpha = 1;
    st.dirty = { x: Math.floor(x0 - pad), y: Math.floor(y0 - pad), w: Math.ceil(x1 - x0 + pad * 2), h: Math.ceil(y1 - y0 + pad * 2) };
  }

  /** Handwriting with an opaque pen: finished segments go onto the page's ink canvas once; only the tip is redrawn. */
  _drawLivePen(st, page, predicted) {
    const n = st.pts.length;
    const { ctx, W, H } = this._ensureInk(page);
    const base = applyNoteStyle(ctx, st.style, W);
    // (the segment between two points is final once the point after them is known: segments 0 … n-3)
    if (n >= 3 && n - 3 > st.drawn) { drawPieces(ctx, st.pts, base, W, H, st.drawn + 1, n - 3); st.drawn = n - 3; }
    ctx.globalAlpha = 1;
    // the newest segment (and predicted points) on the small canvas that travels with the pen
    const tip = this._ensureTip(page);
    const t = tip.ctx, last = st.pts[n - 1], prev = n > 1 ? st.pts[n - 2] : last;
    const ox = Math.round(last.nx * W - tip.size / 2), oy = Math.round(last.ny * H - tip.size / 2);
    t.setTransform(1, 0, 0, 1, 0, 0);
    t.clearRect(0, 0, tip.size, tip.size);
    page.tip.style.transform = `translate(${ox / tip.k}px, ${oy / tip.k}px)`;
    if (page.tip.style.display === 'none') page.tip.style.display = '';
    st.tipUsed = true;
    t.setTransform(1, 0, 0, 1, -ox, -oy);
    applyNoteStyle(t, st.style, W);
    t.lineWidth = Math.max(0.6, base * ((last.w === undefined ? 1 : last.w) + (prev.w === undefined ? 1 : prev.w)) / 2);
    t.beginPath();
    if (n === 1) { t.moveTo(last.nx * W, last.ny * H); t.lineTo(last.nx * W + 0.01, last.ny * H); }
    else tracePath(t, st.pts, W, H, n - 2, n - 1);
    if (predicted) for (const p of predicted) t.lineTo(p.nx * W, p.ny * H);
    t.stroke();
    t.globalAlpha = 1;
  }

  _eraserStyle(ctx, W) {
    ctx.globalAlpha = 0.6;
    ctx.strokeStyle = '#9aa6ba';
    ctx.lineWidth = Math.max(8, W / 60);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
  }

  /**
   * Cached picture of a page's handwriting. Redrawing the page then costs one image copy instead of
   * re-drawing every stroke; adding or removing strokes only repaints the part of the layer they cover.
   */
  _annLayer(page, W, H, list) {
    if (list.length < CACHE_MIN) { page.annCache = null; return null; }
    let c = page.annCache;
    const aspect = page.hPts && page.wPts ? page.hPts / page.wPts : H / W;
    const box = (a) => a._bb || (a._bb = strokeBox(a.pts, a.style, aspect));
    const paint = (ctx, a) => { drawStroke(ctx, a.pts, a.style, W, H); ctx.globalAlpha = 1; };
    if (!c || c.W !== W || c.H !== H) {
      const canvas = document.createElement('canvas');
      canvas.width = W; canvas.height = H;
      c = page.annCache = { canvas, ctx: canvas.getContext('2d'), W, H, ids: new Map(), maxId: 0 };
      for (const a of list) { paint(c.ctx, a); c.ids.set(a.id, box(a)); if (a.id > c.maxId) c.maxId = a.id; }
      return c.canvas;
    }
    // what changed since the layer was painted?
    const now = new Set();
    const dirty = [];
    const fresh = [];
    for (const a of list) { now.add(a.id); if (!c.ids.has(a.id)) { if (a.id > c.maxId) fresh.push(a); else dirty.push(box(a)); } }   // an older stroke coming back (undo) is repainted in place
    for (const [id, bb] of c.ids) if (!now.has(id)) { dirty.push(bb); c.ids.delete(id); }
    if (dirty.length > 40) { page.annCache = null; return this._annLayer(page, W, H, list); }
    for (const bb of dirty) {
      const x = Math.floor(bb.x0 * W) - 2, y = Math.floor(bb.y0 * H) - 2, w = Math.ceil((bb.x1 - bb.x0) * W) + 4, h = Math.ceil((bb.y1 - bb.y0) * H) + 4;
      c.ctx.save();
      c.ctx.beginPath(); c.ctx.rect(x, y, w, h); c.ctx.clip();
      c.ctx.clearRect(x, y, w, h);
      for (const a of list) if (a.id <= c.maxId && boxesTouch(box(a), bb)) paint(c.ctx, a);
      c.ctx.restore();
    }
    for (const a of list) if (a.id <= c.maxId && !c.ids.has(a.id)) c.ids.set(a.id, box(a));
    for (const a of fresh) { paint(c.ctx, a); c.ids.set(a.id, box(a)); if (a.id > c.maxId) c.maxId = a.id; }
    return c.canvas;
  }

  redrawAll() { this.viewer.pages.forEach((p) => { if (p.canvas || p.near) this.redrawPage(p.index); }); }

  redrawPage(index) {
    const page = this.viewer.pages[index];
    if (!page) return;
    if (!page.near && !page.canvas) { page.ink.width = 0; page.ink.height = 0; page.annCache = null; if (!(this.stroke && this.stroke.page === index)) { if (page.wet) { page.wet.width = 0; page.wet.height = 0; } if (page.tip) { page.tip.width = 0; page.tip.height = 0; } } return; }
    const { ctx, W, H } = this._ensureInk(page);
    ctx.clearRect(0, 0, W, H);
    // Handwritten annotations (Note Pen) sit under the AI-pen marks.
    const list = this.annotationsProvider(index);
    const layer = this._annLayer(page, W, H, list);
    if (layer) ctx.drawImage(layer, 0, 0);
    else for (const a of list) drawStroke(ctx, a.pts, a.style, W, H);
    const live = this.stroke && this.stroke.page === index ? this.stroke : null;
    if (live && live.kind === 'note' && !live.style.highlighter && live.drawn >= 0) { const base = applyNoteStyle(ctx, live.style, W); drawPieces(ctx, live.pts, base, W, H, 0, live.drawn); }
    ctx.globalAlpha = 1;
    const sels = this.selectionsProvider().filter((s) => s.page === index);
    for (const s of sels) {
      // Highlight detected text. Compare mode (v1.6): passage A is blue, passage B is red.
      const tone = s.tone === 'a' ? TONE_A : (s.tone === 'b' ? TONE_B : null);
      ctx.fillStyle = tone ? tone.fill : (s.current || s.preview ? 'rgba(255, 199, 44, 0.38)' : 'rgba(255, 199, 44, 0.22)');
      for (const r of s.rectsN) {
        const x = r.x0 * W, y = r.y0 * H, w = (r.x1 - r.x0) * W, h = (r.y1 - r.y0) * H;
        ctx.fillRect(x, y, w, h);
      }
      if (s.preview && s.rectsN.length) {
        // v1.7: a selection that is shown for confirmation before anything is sent
        ctx.save(); ctx.setLineDash([7, 5]); ctx.strokeStyle = 'rgba(190, 110, 0, 0.95)'; ctx.lineWidth = Math.max(1.5, W / 420);
        for (const r of s.rectsN) ctx.strokeRect(r.x0 * W - 1, r.y0 * H - 1, (r.x1 - r.x0) * W + 2, (r.y1 - r.y0) * H + 2);
        ctx.restore();
      }
      if (!s.rectsN.length && s.regionN) {
        // Scanned page: outline the region used.
        ctx.save();
        ctx.setLineDash([8, 6]);
        ctx.strokeStyle = tone ? tone.line : 'rgba(214, 150, 0, 0.9)';
        ctx.lineWidth = Math.max(1.5, W / 400);
        const r = s.regionN;
        ctx.strokeRect(r.x0 * W, r.y0 * H, (r.x1 - r.x0) * W, (r.y1 - r.y0) * H);
        ctx.restore();
      }
      this._strokeStyle(ctx, W, true);
      if (tone) ctx.strokeStyle = tone.line;
      for (const st of s.strokes) this._path(ctx, st.pts, W, H);
      if (tone && s.regionN) this._badge(ctx, W, H, s.regionN, s.tone === 'a' ? 'A' : 'B', tone.solid);
    }
    // Search result highlight (blue), separate from AI-pen selections (yellow).
    const sh = this.searchHighlight;
    if (sh && sh.page === index) {
      ctx.fillStyle = 'rgba(45, 81, 150, 0.16)';
      ctx.strokeStyle = 'rgba(45, 81, 150, 0.75)';
      ctx.lineWidth = Math.max(1.5, W / 450);
      for (const r of sh.rectsN) {
        const x = r.x0 * W, y = r.y0 * H, w = (r.x1 - r.x0) * W, h = (r.y1 - r.y0) * H;
        ctx.fillRect(x, y, w, h);
        ctx.strokeRect(x, y, w, h);
      }
    }
    // Strokes still waiting for the completion interval.
    this._strokeStyle(ctx, W, false);
    if (this.mode === 'compare') ctx.strokeStyle = (this.compareTone === 'b' ? TONE_B : TONE_A).solid;
    for (const st of this.pending) if (st.page === index) this._path(ctx, st.pts, W, H);
  }
}
