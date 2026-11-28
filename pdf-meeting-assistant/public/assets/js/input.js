// Pointer input: stylus drawing (AI Pen), finger pan with inertia, two-finger
// pinch-zoom, palm rejection, multi-stroke grouping, and ink rendering.

const COMPLETE_DELAY_MS = 650;    // wait after pen-up for more strokes
const PALM_GRACE_MS = 600;        // ignore touches this long after pen activity
const PALM_MAX_CONTACT = 38;      // CSS px; bigger touch contacts are palms

export function isIOS() {
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

/** Phone-sized touch device (iPhone / Android phone), not a tablet. */
export function detectPhone() {
  if (/iPhone|iPod/.test(navigator.userAgent)) return true;
  const coarse = window.matchMedia && matchMedia('(pointer: coarse)').matches;
  return !!coarse && Math.min(screen.width, screen.height) < 600;
}

export class InputController extends EventTarget {
  constructor(viewer) {
    super();
    this.viewer = viewer;
    this.el = viewer.viewerEl;
    this.mode = 'pen';            // 'pen' | 'scroll'
    this.fingerSetting = 'auto';  // 'auto' | 'on' | 'off'
    this.isPhone = detectPhone();
    this.enabled = true;
    this.touches = new Map();     // pointerId -> {x,y,t}
    this.stroke = null;           // active stroke {page, pts:[{nx,ny}], pointerId}
    this.pending = [];            // strokes waiting for the completion timer
    this.pendingPage = -1;
    this.timer = 0;
    this.lastPenTime = 0;
    this.penSeen = false;
    this.pan = null;
    this.inertia = 0;
    this.pinch = null;
    this.selectionsProvider = () => [];
    this.searchHighlight = null;   // {page, rectsN} from a tapped search result

    const el = this.el;
    el.addEventListener('pointerdown', (e) => this._down(e));
    el.addEventListener('pointermove', (e) => this._move(e));
    el.addEventListener('pointerup', (e) => this._up(e));
    el.addEventListener('pointercancel', (e) => this._up(e, true));
    el.addEventListener('lostpointercapture', (e) => { if (this.stroke && this.stroke.pointerId === e.pointerId) this._up(e); });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    // Belt and braces: stop the browser from scrolling/zooming natively while drawing.
    el.addEventListener('touchstart', (e) => { if (this.stroke || e.touches.length > 1) e.preventDefault(); }, { passive: false });
    el.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
    // iOS Safari ignores user-scalable=no; stop its native page pinch-zoom.
    for (const g of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(g, (e) => e.preventDefault(), { passive: false });
    el.addEventListener('wheel', (e) => {
      if (e.ctrlKey) { e.preventDefault(); this.viewer.zoomBy(Math.exp(-e.deltaY / 300), e.clientX, e.clientY); }
    }, { passive: false });
    viewer.addEventListener('layout', () => this.redrawAll());
    viewer.addEventListener('rendered', (e) => this.redrawPage(e.detail.index));
  }

  /**
   * Finger drawing in AI Pen mode. 'auto' enables it on phones (iPhone,
   * Android phones) until a stylus is used; tablets keep the original
   * behaviour (pen draws, fingers navigate).
   */
  get fingerDraw() {
    if (this.fingerSetting === 'on') return true;
    if (this.fingerSetting === 'off') return false;
    return this.isPhone && !this.penSeen;
  }

  setMode(mode) { this.mode = mode; this.el.classList.toggle('mode-pen', mode === 'pen'); }

  // ------------------------------------------------------------ routing
  _isDrawPointer(e) {
    if (this.mode !== 'pen' || !this.enabled || !this.viewer.pages.length) return false;
    if (e.pointerType === 'pen') return true;
    if (e.pointerType === 'mouse') return e.button === 0;
    if (e.pointerType === 'touch') {
      if (!this.fingerDraw || this.touches.size !== 0) return false;
      // Phones have no palm on the screen; fingers report large contact sizes on iOS.
      return this.isPhone ? performance.now() - this.lastPenTime > PALM_GRACE_MS : !this._looksLikePalm(e);
    }
    return false;
  }

  _looksLikePalm(e) {
    if ((e.width || 0) > PALM_MAX_CONTACT || (e.height || 0) > PALM_MAX_CONTACT) return true;
    if (this.stroke && this.stroke.pointerType === 'pen') return true;
    return performance.now() - this.lastPenTime < PALM_GRACE_MS;
  }

  _down(e) {
    // Buttons inside the document area (Back, the empty-screen upload button) get their tap.
    if (e.target && e.target.closest && e.target.closest('button, a, input, label, .empty-card')) return;
    this._stopInertia();
    if (e.pointerType === 'pen') { this.penSeen = true; this.lastPenTime = performance.now(); }
    if (this.stroke) {
      // A second finger while finger-drawing → it was a pan/pinch, not a stroke.
      if (e.pointerType === 'touch' && this.stroke.pointerType === 'touch') {
        // Keep the first finger as a navigation pointer so the pair becomes a pinch/pan.
        const first = this.stroke;
        this._discardStroke();
        this.touches.set(first.pointerId, { x: first.lastX, y: first.lastY });
      } else {
        return;
      }
    }
    if (this._isDrawPointer(e)) {
      e.preventDefault();
      // Palm resting first then pen: stop the palm's pan.
      if (e.pointerType === 'pen') { this.pan = null; this.touches.clear(); }
      const hit = this.viewer.pageAt(e.clientX, e.clientY, false);
      if (!hit) return;
      if (this.pending.length && hit.index !== this.pendingPage) this._flush();
      clearTimeout(this.timer);
      try { this.el.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
      this.stroke = { page: hit.index, pts: [{ nx: hit.nx, ny: hit.ny }], pointerId: e.pointerId, pointerType: e.pointerType, lastX: e.clientX, lastY: e.clientY, t0: performance.now() };
      this.dispatchEvent(new CustomEvent('strokestart'));
      return;
    }
    // Navigation pointers.
    if (e.pointerType === 'touch' && this.penSeen && this._looksLikePalm(e)) return; // palm rejection (stylus devices)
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
    this.dispatchEvent(new CustomEvent('gesture', { detail: { page: strokes[0].page, strokes } }));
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

  _path(ctx, pts, W, H) {
    if (!pts.length) return;
    ctx.beginPath();
    ctx.moveTo(pts[0].nx * W, pts[0].ny * H);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].nx * W, pts[i].ny * H);
    ctx.stroke();
  }

  _drawLiveSegment(page) {
    const { ctx, W, H } = this._ensureInk(page);
    const pts = this.stroke.pts;
    if (pts.length < 2) return;
    this._strokeStyle(ctx, W, false);
    const n = pts.length;
    // Draw the newest segments only (cheap, smooth on low-end tablets).
    const from = Math.max(0, n - 6);
    this._path(ctx, pts.slice(from), W, H);
  }

  redrawAll() { this.viewer.pages.forEach((p) => { if (p.canvas || p.near) this.redrawPage(p.index); }); }

  redrawPage(index) {
    const page = this.viewer.pages[index];
    if (!page) return;
    if (!page.near && !page.canvas) { page.ink.width = 0; page.ink.height = 0; return; }
    const { ctx, W, H } = this._ensureInk(page);
    ctx.clearRect(0, 0, W, H);
    const sels = this.selectionsProvider().filter((s) => s.page === index);
    for (const s of sels) {
      // Highlight detected text.
      ctx.fillStyle = s.current ? 'rgba(255, 199, 44, 0.38)' : 'rgba(255, 199, 44, 0.22)';
      for (const r of s.rectsN) {
        const x = r.x0 * W, y = r.y0 * H, w = (r.x1 - r.x0) * W, h = (r.y1 - r.y0) * H;
        ctx.fillRect(x, y, w, h);
      }
      if (!s.rectsN.length && s.regionN) {
        // Scanned page: outline the region used.
        ctx.save();
        ctx.setLineDash([8, 6]);
        ctx.strokeStyle = 'rgba(214, 150, 0, 0.9)';
        ctx.lineWidth = Math.max(1.5, W / 400);
        const r = s.regionN;
        ctx.strokeRect(r.x0 * W, r.y0 * H, (r.x1 - r.x0) * W, (r.y1 - r.y0) * H);
        ctx.restore();
      }
      this._strokeStyle(ctx, W, true);
      for (const st of s.strokes) this._path(ctx, st.pts, W, H);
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
    for (const st of this.pending) if (st.page === index) this._path(ctx, st.pts, W, H);
    if (this.stroke && this.stroke.page === index) this._path(ctx, this.stroke.pts, W, H);
  }
}
