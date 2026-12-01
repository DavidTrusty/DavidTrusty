// Pointer input: drawing with finger or stylus (AI Pen and Note Pen modes),
// finger pan with inertia, two-finger pinch-zoom, palm rejection,
// multi-stroke grouping, and ink / annotation rendering.
//
// Input settings (v1.3):
//   'auto'   — one finger draws and the stylus draws; while a stylus is being
//              used (or hovering), touches are treated as a resting palm.
//              Finger drawing comes back by itself a moment after the stylus
//              stops — it is never switched off permanently.
//   'finger' — one finger always draws (stylus too).
//   'stylus' — only the stylus draws; fingers scroll and zoom.
// In every setting two fingers scroll and pinch-zoom, and Scroll mode never draws.

const COMPLETE_DELAY_MS = 650;    // wait after pen-up for more strokes
const INTERACTIVE = 'button, a, input, label, select, textarea, .empty-card, .cmp-bar, .note-palette';
const PALM_GRACE_MS = 600;        // ignore touches this long after stylus activity
const PEN_RECENT_MS = 10_000;     // "a stylus is in use" window for contact-size palm checks
const PALM_MAX_CONTACT = 64;      // CSS px; only used while a stylus is in use (Samsung fingers report up to ~50px)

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

export class InputController extends EventTarget {
  constructor(viewer) {
    super();
    this.viewer = viewer;
    this.el = viewer.viewerEl;
    this.mode = 'pen';            // 'pen' (AI Pen) | 'note' (Note Pen) | 'scroll'
    this.fingerSetting = 'auto';  // 'auto' | 'finger' | 'stylus'
    this.isPhone = detectPhone();
    this.enabled = true;
    this.touches = new Map();     // pointerId -> {x,y}
    this.stroke = null;           // active stroke {page, pts:[{nx,ny}], pointerId, kind}
    this.pending = [];            // AI-pen strokes waiting for the completion timer
    this.pendingPage = -1;
    this.timer = 0;
    this.lastPenTime = -1e9;
    this.penSeen = false;
    this.pan = null;
    this.inertia = 0;
    this.pinch = null;
    this.selectionsProvider = () => [];
    this.annotationsProvider = () => [];   // Note-pen strokes for a page
    this.noteStyle = { color: '#14284b', width: 0.0035, highlighter: false, eraser: false };
    this.searchHighlight = null;   // {page, rectsN} from a tapped search result

    const el = this.el;
    el.addEventListener('pointerdown', (e) => this._down(e));
    el.addEventListener('pointermove', (e) => this._move(e));
    el.addEventListener('pointerup', (e) => this._up(e));
    el.addEventListener('pointercancel', (e) => this._up(e, true));
    el.addEventListener('lostpointercapture', (e) => { if (this.stroke && this.stroke.pointerId === e.pointerId) this._up(e); });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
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
  }

  _drawMode() { return DRAW_MODES.includes(this.mode); }

  /** Does a single finger draw right now (in a drawing mode)? */
  get fingerDraw() {
    if (this.fingerSetting === 'stylus') return false;
    if (this.fingerSetting === 'finger') return true;
    // auto: fingers draw unless a stylus is being used this very moment.
    return !this._penActive();
  }

  _penActive() { return (this.stroke && this.stroke.pointerType === 'pen') || performance.now() - this.lastPenTime < PALM_GRACE_MS; }

  setMode(mode) {
    const changed = mode !== this.mode;
    this.mode = mode;
    this.el.classList.toggle('mode-compare', mode === 'compare');
    this.el.classList.toggle('mode-pen', mode === 'pen');
    this.el.classList.toggle('mode-note', mode === 'note');
    this.el.classList.toggle('mode-scroll', mode === 'scroll');
    if ((mode !== 'pen' && mode !== 'compare') || changed) this.cancelPending();
  }

  // ------------------------------------------------------------ routing
  _isDrawPointer(e) {
    if (!this._drawMode() || !this.enabled || !this.viewer.pages.length) return false;
    if (e.pointerType === 'pen') return true;
    if (e.pointerType === 'mouse') return e.button === 0;
    if (e.pointerType === 'touch') return this.fingerDraw && this.touches.size === 0 && !this._looksLikePalm(e);
    return false;
  }

  /** Palm rejection: only while a stylus is (or was just) in use. */
  _looksLikePalm(e) {
    if (this._penActive()) return true;
    if (performance.now() - this.lastPenTime < PEN_RECENT_MS) {
      if ((e.width || 0) > PALM_MAX_CONTACT || (e.height || 0) > PALM_MAX_CONTACT) return true;
    }
    return false;
  }

  _down(e) {
    // Buttons inside the document area (Back, the empty-screen upload button) get their tap.
    if (e.target && e.target.closest && e.target.closest(INTERACTIVE)) return;
    this._stopInertia();
    if (e.pointerType === 'pen') { this.penSeen = true; this.lastPenTime = performance.now(); }
    if (this.stroke) {
      // A second finger while finger-drawing → it was a pan/pinch, not a stroke.
      if (e.pointerType === 'touch' && this.stroke.pointerType === 'touch') {
        const first = this.stroke;
        this._discardStroke();
        this.touches.set(first.pointerId, { x: first.lastX, y: first.lastY });
      } else {
        return;
      }
    }
    const drawHit = this._isDrawPointer(e) ? this.viewer.pageAt(e.clientX, e.clientY, false) : null;
    // v1.5: a finger that lands OUTSIDE every page (grey margin, below the last page) cannot draw —
    // it scrolls / pinch-zooms instead of being ignored.
    if (this._isDrawPointer(e) && (drawHit || e.pointerType !== 'touch')) {
      e.preventDefault();
      // Palm resting first then stylus: stop the palm's pan.
      if (e.pointerType === 'pen') { this.pan = null; this.touches.clear(); if (this.pinch) { this.pinch = null; this.viewer.endPinch(); } }
      const hit = drawHit;
      if (!hit) return;
      const kind = this.mode === 'note' ? (this.noteStyle.eraser ? 'erase' : 'note') : 'ai';
      if (kind === 'ai' && this.pending.length && hit.index !== this.pendingPage) this._flush();
      if (kind === 'ai') clearTimeout(this.timer);
      try { this.el.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
      this.stroke = { page: hit.index, pts: [{ nx: hit.nx, ny: hit.ny }], pointerId: e.pointerId, pointerType: e.pointerType, lastX: e.clientX, lastY: e.clientY, t0: performance.now(), kind, style: { ...this.noteStyle } };
      this.dispatchEvent(new CustomEvent('strokestart', { detail: { kind } }));
      return;
    }
    // Navigation pointers.
    if (e.pointerType === 'touch' && this._looksLikePalm(e)) return; // resting palm while using the stylus
    if (e.pointerType === 'pen' && this._drawMode()) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try { this.el.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
    if (this.touches.size === 1) {
      this.pan = { x: e.clientX, y: e.clientY, samples: [{ x: e.clientX, y: e.clientY, t: performance.now() }] };
    } else if (this.touches.size === 2) {
      this.pan = null;
      const [a, b] = [...this.touches.values()];
      this.pinch = { d0: Math.hypot(a.x - b.x, a.y - b.y) || 1 };
      this.viewer.beginPinch((a.x + b.x) / 2, (a.y + b.y) / 2);
    }
  }

  _move(e) {
    if (e.pointerType === 'pen') this.lastPenTime = performance.now(); // includes S Pen hover
    if (this.stroke && e.pointerId === this.stroke.pointerId) {
      e.preventDefault();
      if (e.pointerType === 'pen') this.lastPenTime = performance.now();
      const evs = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [e];
      const page = this.viewer.pages[this.stroke.page];
      const r = page.el.getBoundingClientRect();
      this.stroke.lastX = e.clientX; this.stroke.lastY = e.clientY;
      for (const ce of (evs.length ? evs : [e])) {
        this.stroke.pts.push({ nx: (ce.clientX - r.left) / r.width, ny: (ce.clientY - r.top) / r.height });
      }
      this._drawLiveSegment(page, r);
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
      const dx = e.clientX - this.pan.x, dy = e.clientY - this.pan.y;
      this.el.scrollLeft -= dx;
      this.el.scrollTop -= dy;
      this.pan.x = e.clientX; this.pan.y = e.clientY;
      const now = performance.now();
      this.pan.samples.push({ x: e.clientX, y: e.clientY, t: now });
      while (this.pan.samples.length > 2 && now - this.pan.samples[0].t > 100) this.pan.samples.shift();
    }
  }

  _up(e, cancelled = false) {
    if (this.stroke && e.pointerId === this.stroke.pointerId) {
      if (e.pointerType === 'pen') this.lastPenTime = performance.now();
      const s = this.stroke;
      this.stroke = null;
      if (cancelled && s.pts.length < 3) { this.redrawPage(s.page); return; }
      if (s.kind === 'note' || s.kind === 'erase') {
        this.dispatchEvent(new CustomEvent(s.kind === 'note' ? 'annotation' : 'erase', { detail: { page: s.page, pts: s.pts, style: s.style } }));
        this.redrawPage(s.page);
        return;
      }
      this.pending.push({ page: s.page, pts: s.pts });
      this.pendingPage = s.page;
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this._flush(), COMPLETE_DELAY_MS);
      return;
    }
    if (!this.touches.has(e.pointerId)) return;
    this.touches.delete(e.pointerId);
    if (this.pinch && this.touches.size < 2) {
      this.pinch = null;
      this.viewer.endPinch();
      // Remaining finger continues as a pan.
      const rest = [...this.touches.values()][0];
      this.pan = rest ? { x: rest.x, y: rest.y, samples: [{ x: rest.x, y: rest.y, t: performance.now() }] } : null;
      return;
    }
    if (this.pan && this.touches.size === 0) {
      const s = this.pan.samples;
      this.pan = null;
      if (s.length >= 2 && !cancelled) {
        const a = s[0], b = s[s.length - 1];
        const dt = Math.max(1, b.t - a.t);
        if (performance.now() - b.t < 80) this._startInertia(-(b.x - a.x) / dt, -(b.y - a.y) / dt);
      }
    }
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
    if (s) this.redrawPage(s.page);
  }

  _flush() {
    clearTimeout(this.timer);
    if (!this.pending.length) return;
    const strokes = this.pending;
    this.pending = [];
    this.dispatchEvent(new CustomEvent('gesture', { detail: { page: strokes[0].page, strokes, mode: this.mode } }));
  }

  /** Cancel strokes that are waiting for the completion interval. */
  cancelPending() {
    clearTimeout(this.timer);
    const pages = new Set(this.pending.map((s) => s.page));
    this.pending = [];
    if (this.stroke) { pages.add(this.stroke.page); this.stroke = null; }
    pages.forEach((p) => this.redrawPage(p));
  }

  // ------------------------------------------------------------ ink drawing
  _ensureInk(page) {
    const r = page.el.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(page.el.clientWidth * dpr), h = Math.round(page.el.clientHeight * dpr);
    // Cap ink canvas memory at high zoom.
    const cap = isIOS() ? 3_000_000 : 6_000_000;
    let k = 1;
    if (w * h > cap) k = Math.sqrt(cap / (w * h));
    const W = Math.max(1, Math.round(w * k)), H = Math.max(1, Math.round(h * k));
    if (page.ink.width !== W || page.ink.height !== H) { page.ink.width = W; page.ink.height = H; }
    return { ctx: page.ink.getContext('2d'), W, H, r };
  }

  _strokeStyle(ctx, W, settled) {
    const css = getComputedStyle(document.documentElement);
    ctx.strokeStyle = settled ? 'rgba(30, 58, 110, 0.45)' : (css.getPropertyValue('--ink').trim() || 'rgba(30,58,110,.85)');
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
    ctx.moveTo(pts[0].nx * W, pts[0].ny * H);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].nx * W, pts[i].ny * H);
    ctx.stroke();
  }

  _drawLiveSegment(page) {
    const st = this.stroke;
    if (st.kind === 'note' && st.style.highlighter) {
      // Highlighter is translucent: redraw the page once per frame so overlaps stay even.
      if (!this._hlFrame) this._hlFrame = requestAnimationFrame(() => { this._hlFrame = 0; this.redrawPage(st.page); });
      return;
    }
    const { ctx, W, H } = this._ensureInk(page);
    const pts = st.pts;
    if (pts.length < 2) return;
    if (st.kind === 'note') this._noteStyle(ctx, W, st.style);
    else if (st.kind === 'erase') this._eraserStyle(ctx, W);
    else { this._strokeStyle(ctx, W, false); if (this.mode === 'compare') ctx.strokeStyle = (this.compareTone === 'b' ? TONE_B : TONE_A).solid; }
    const n = pts.length;
    // Draw the newest segments only (cheap, smooth on low-end tablets).
    const from = Math.max(0, n - 6);
    this._path(ctx, pts.slice(from), W, H);
  }

  _noteStyle(ctx, W, style) {
    ctx.globalAlpha = style.highlighter ? 0.35 : 1;
    ctx.strokeStyle = style.color;
    ctx.lineWidth = Math.max(1.2, style.width * W * (style.highlighter ? 4 : 1));
    ctx.lineCap = style.highlighter ? 'butt' : 'round';
    ctx.lineJoin = 'round';
  }

  _eraserStyle(ctx, W) {
    ctx.globalAlpha = 0.6;
    ctx.strokeStyle = '#9aa6ba';
    ctx.lineWidth = Math.max(8, W / 60);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
  }

  redrawAll() { this.viewer.pages.forEach((p) => { if (p.canvas || p.near) this.redrawPage(p.index); }); }

  redrawPage(index) {
    const page = this.viewer.pages[index];
    if (!page) return;
    if (!page.near && !page.canvas) { page.ink.width = 0; page.ink.height = 0; return; }
    const { ctx, W, H } = this._ensureInk(page);
    ctx.clearRect(0, 0, W, H);
    // Handwritten annotations (Note Pen) sit under the AI-pen marks.
    for (const a of this.annotationsProvider(index)) { this._noteStyle(ctx, W, a.style); this._path(ctx, a.pts, W, H); }
    if (this.stroke && this.stroke.page === index && this.stroke.kind === 'note') { this._noteStyle(ctx, W, this.stroke.style); this._path(ctx, this.stroke.pts, W, H); }
    ctx.globalAlpha = 1;
    const sels = this.selectionsProvider().filter((s) => s.page === index);
    for (const s of sels) {
      // Highlight detected text. Compare mode (v1.6): passage A is blue, passage B is red.
      const tone = s.tone === 'a' ? TONE_A : (s.tone === 'b' ? TONE_B : null);
      ctx.fillStyle = tone ? tone.fill : (s.current ? 'rgba(255, 199, 44, 0.38)' : 'rgba(255, 199, 44, 0.22)');
      for (const r of s.rectsN) {
        const x = r.x0 * W, y = r.y0 * H, w = (r.x1 - r.x0) * W, h = (r.y1 - r.y0) * H;
        ctx.fillRect(x, y, w, h);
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
    if (this.stroke && this.stroke.page === index && this.stroke.kind === 'ai') this._path(ctx, this.stroke.pts, W, H);
    if (this.stroke && this.stroke.page === index && this.stroke.kind === 'erase') { this._eraserStyle(ctx, W); this._path(ctx, this.stroke.pts, W, H); ctx.globalAlpha = 1; }
  }
}
