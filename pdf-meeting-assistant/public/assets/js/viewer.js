// PDF viewer: lazy page rendering with PDF.js, zoom anchored to a focal point,
// memory caps for large documents. All rendering happens on the tablet.

import * as pdfjsLib from '../vendor/pdfjs/pdf.min.js';
import { buildTextModel, buildDomTextModel, emptyTextModel } from './textmodel.js';

const PDFJS_BASE = new URL('../vendor/pdfjs/', import.meta.url).href;
pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_BASE + 'pdf.worker.min.js';

export { pdfjsLib };

// One PDF.js worker for the whole session, shared by every document (reader, Compare, import, OCR). PDF.js would
// otherwise start — and fetch — a new worker script for each document and stop it on close; keeping one means
// opening the next document needs nothing from the network (so it also works where the worker script cannot be
// re-read offline) and starts faster. Recreated if it has been destroyed.
let _pdfWorker = null;
export function pdfWorker() {
  if (!_pdfWorker || _pdfWorker.destroyed) {
    try { _pdfWorker = new pdfjsLib.PDFWorker({ name: 'mas-pdf' }); } catch (_) { _pdfWorker = null; }
  }
  return _pdfWorker || undefined;        // undefined → PDF.js makes its own, as before
}

const MIN_SCALE = 0.25;
const MAX_SCALE = 6;
// iOS Safari has a hard total canvas-memory budget; use tighter limits there.
const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const MAX_CANVAS_PIXELS = IOS ? 4_000_000 : 8_000_000;   // per page canvas
const KEEP_RENDERED_MARGIN = IOS ? 1 : 2;                 // pages kept rendered beyond the observed area

export class Viewer extends EventTarget {
  constructor(viewerEl, pagesEl) {
    super();
    this.viewerEl = viewerEl;
    this.pagesEl = pagesEl;
    this.reserve = { left: 0, right: 0 };   // v1.9: room kept free for the floating pen bar beside the page
    this.pdf = null;
    this.pages = [];          // {index, wPts, hPts, el, canvas, ink, label, renderedScale, task, near, proxy}
    this.scale = 1;
    this.fitMode = 'width';   // 'width' | 'page' | null (manual)
    this.currentPage = 0;
    this.docId = 0;
    this.fontNames = new Map(); this._fontLookups = 0;
    this._renderBusy = false;
    this._pinch = null;
    this._io = null;
    this._onScroll = this._onScroll.bind(this);
    viewerEl.addEventListener('scroll', this._onScroll, { passive: true });
    this._ro = new ResizeObserver(() => this._onResize());
    this._ro.observe(viewerEl);
    this._lastSize = { w: viewerEl.clientWidth, h: viewerEl.clientHeight };
  }

  get dpr() { return Math.min(window.devicePixelRatio || 1, IOS ? 2.5 : 3); }
  get pageCount() { return this.pages.length; }

  /**
   * Open a non-PDF document (v1.3): {type:'html', pages:[{el,w,h}], cleanup} for Word/ODT/RTF/TXT/DOC
   * or {type:'image', pages:[{bitmap,w,h}]} for photographs and scans.
   */
  openPages(src) {
    this.close();
    this.docId++;
    this.kind = src.type;
    this.source = src;
    this.pagesEl.textContent = '';
    this.pages = [];
    const frag = document.createDocumentFragment();
    src.pages.forEach((sp, i) => {
      const el = document.createElement('div');
      el.className = 'page' + (src.type === 'html' ? ' page-is-html' : '');
      el.dataset.index = String(i);
      const label = document.createElement('div');
      label.className = 'page-label';
      label.textContent = String(i + 1);
      el.appendChild(label);
      let html = null;
      if (src.type === 'html') {
        html = document.createElement('div');
        html.className = 'page-html';
        html.style.width = sp.w + 'px';
        html.style.height = sp.h + 'px';
        html.appendChild(sp.el);
        el.appendChild(html);
      }
      const ink = document.createElement('canvas');
      ink.className = 'ink';
      ink.width = 0; ink.height = 0;
      el.appendChild(ink);
      frag.appendChild(el);
      this.pages.push({ index: i, wPts: sp.w, hPts: sp.h, el, canvas: null, ink, label, renderedScale: 0, task: null, near: false, proxy: null, sized: true, html, bitmap: sp.bitmap || null });
    });
    this.pagesEl.appendChild(frag);
    this.fitMode = 'width';
    this.scale = this._fitScale('width');
    this._layout();
    this.viewerEl.scrollTop = 0;
    this.viewerEl.scrollLeft = 0;
    this._setupObserver();
    this._emit('scalechange');
    this._onScroll();
  }

  /** Text model of a page (same structure for PDF, HTML and image pages). */
  async getTextModel(index) {
    const p = this.pages[index];
    if (!p) return null;
    if (this.kind === 'html') return buildDomTextModel(p.html, p.el, p.wPts, p.hPts);
    if (this.kind === 'image') return emptyTextModel(p.wPts, p.hPts);
    const page = await this.getPage(index);
    const tc = await page.getTextContent();
    await this._resolveFontNames(page, tc);
    return buildTextModel(tc, page.getViewport({ scale: 1 }), pdfjsLib.Util.transform);
  }

  /** Real font names ("…-Bold") for the heading detector. Font ids are shared across pages, so this costs a few pages only. */
  async _resolveFontNames(page, tc) {
    const todo = new Set();
    for (const it of tc.items) if (it.fontName && !this.fontNames.has(it.fontName)) todo.add(it.fontName);
    if (!todo.size || this._fontLookups >= 60) return;
    this._fontLookups++;
    const names = this.fontNames;
    try {
      await page.getOperatorList();
      for (const id of todo) {
        let name = '';
        try { if (page.commonObjs.has(id)) { const f = page.commonObjs.get(id); name = (f && (f.name || f.loadedName)) || ''; } } catch (_) { /* not loaded */ }
        names.set(id, name);
      }
    } catch (_) { for (const id of todo) names.set(id, ''); }
  }

  async open(data, password) {
    this.close();
    const myDoc = ++this.docId;
    this.fontNames = new Map(); this._fontLookups = 0;
    const task = pdfjsLib.getDocument({
      worker: pdfWorker(),
      data,
      password,
      cMapUrl: PDFJS_BASE + 'cmaps/',
      cMapPacked: true,
      standardFontDataUrl: PDFJS_BASE + 'standard_fonts/',
      isEvalSupported: false,
      // WebKit has ImageDecoder, but it drew some scanned (JPEG) pages blank in testing (tests/fixtures/ocr/scan-2pages.pdf
      // page 1); PDF.js's own JPEG decoder draws them correctly on every engine.
      isImageDecoderSupported: false,
      enableXfa: false,
      useSystemFonts: true,
      disableAutoFetch: true,
      maxImageSize: 64 * 1024 * 1024,
    });
    this._loadingTask = task;
    const pdf = await task.promise;
    if (myDoc !== this.docId) { pdf.destroy(); return null; }
    this.pdf = pdf;
    this.kind = 'pdf';
    const first = await pdf.getPage(1);
    const vp = first.getViewport({ scale: 1 });
    this.pagesEl.textContent = '';
    this.pages = [];
    const frag = document.createDocumentFragment();
    for (let i = 0; i < pdf.numPages; i++) {
      const el = document.createElement('div');
      el.className = 'page';
      el.dataset.index = String(i);
      const label = document.createElement('div');
      label.className = 'page-label';
      label.textContent = String(i + 1);
      el.appendChild(label);
      const ink = document.createElement('canvas');
      ink.className = 'ink';
      ink.width = 0; ink.height = 0;
      el.appendChild(ink);
      frag.appendChild(el);
      this.pages.push({ index: i, wPts: vp.width, hPts: vp.height, el, canvas: null, ink, label, renderedScale: 0, task: null, near: false, proxy: i === 0 ? first : null, sized: i === 0 });
    }
    this.pagesEl.appendChild(frag);
    this.fitMode = 'width';
    this.scale = this._fitScale('width');
    this._layout();
    this.viewerEl.scrollTop = 0;
    this.viewerEl.scrollLeft = 0;
    this._setupObserver();
    this._sizeAllPagesInBackground(myDoc);
    this._emit('scalechange');
    this._onScroll();
    return pdf;
  }

  close() {
    this.docId++;
    if (this._io) { this._io.disconnect(); this._io = null; }
    for (const p of this.pages) {
      if (p.task) { try { p.task.cancel(); } catch (_) { /* ignore */ } }
      if (p.canvas) { p.canvas.width = 0; p.canvas.height = 0; }
      p.ink.width = 0; p.ink.height = 0;
    }
    this.pages = [];
    this.pagesEl.textContent = '';
    if (this._loadingTask) { try { this._loadingTask.destroy(); } catch (_) { /* ignore */ } this._loadingTask = null; }
    if (this.pdf) { try { this.pdf.destroy(); } catch (_) { /* ignore */ } }
    this.pdf = null;
    if (this.source) {
      for (const sp of this.source.pages || []) if (sp.bitmap && sp.bitmap.close) sp.bitmap.close();
      if (this.source.cleanup) this.source.cleanup();
    }
    this.source = null;
    this.kind = null;
    this.currentPage = 0;
  }

  async getPage(index) {
    const p = this.pages[index];
    if (!p) throw new Error('no page');
    if (!p.proxy) p.proxy = await this.pdf.getPage(index + 1);
    return p.proxy;
  }

  async _sizeAllPagesInBackground(myDoc) {
    // Pages may have different sizes; fix placeholders progressively.
    for (let i = 1; i < this.pages.length; i++) {
      if (myDoc !== this.docId) return;
      const p = this.pages[i];
      if (p.sized) continue;
      try {
        const proxy = await this.pdf.getPage(i + 1);
        if (myDoc !== this.docId) return;
        // Release proxy refs for far-away pages to save memory on big docs.
        const vp = proxy.getViewport({ scale: 1 });
        if (Math.abs(vp.width - p.wPts) > 0.5 || Math.abs(vp.height - p.hPts) > 0.5) {
          const anchor = this._anchorAtViewerCenter();
          p.wPts = vp.width; p.hPts = vp.height;
          this._layoutPage(p);
          this._restoreAnchor(anchor);
        }
        p.sized = true;
        if (Math.abs(i - this.currentPage) > 6) proxy.cleanup();
        else p.proxy = proxy;
      } catch (_) { /* ignore */ }
      if (i % 20 === 0) await new Promise((r) => setTimeout(r, 0));
    }
  }

  // ------------------------------------------------------------ layout/zoom
  _fitScale(mode) {
    if (!this.pages.length) return 1;
    const ref = this.pages[Math.min(this.currentPage, this.pages.length - 1)];
    const w = this.viewerEl.clientWidth - 32 - this.reserve.left - this.reserve.right;
    const h = this.viewerEl.clientHeight - 32;
    const sw = w / ref.wPts;
    const s = mode === 'page' ? Math.min(sw, h / ref.hPts) : sw;
    return clamp(s, MIN_SCALE, MAX_SCALE);
  }

  _layoutPage(p) {
    p.el.style.width = Math.floor(p.wPts * this.scale) + 'px';
    p.el.style.height = Math.floor(p.hPts * this.scale) + 'px';
    if (p.html) p.html.style.transform = `scale(${this.scale})`;
  }

  _layout() {
    for (const p of this.pages) this._layoutPage(p);
    this._emit('layout');
    this._scheduleRender();
  }

  setScale(newScale, clientX, clientY, mode = null) {
    newScale = clamp(newScale, MIN_SCALE, MAX_SCALE);
    this.fitMode = mode;
    if (!this.pages.length) { this.scale = newScale; return; }
    const r = this.viewerEl.getBoundingClientRect();
    if (clientX == null) { clientX = r.left + r.width / 2; clientY = r.top + r.height / 2; }
    const anchor = this._anchorAt(clientX, clientY);
    this.scale = newScale;
    this._layout();
    this._restoreAnchor(anchor);
    this._emit('scalechange');
  }

  zoomBy(factor, clientX, clientY) { this.setScale(this.scale * factor, clientX, clientY, null); }
  fit(mode) { this.setScale(this._fitScale(mode), null, null, mode); }
  get zoomPercent() { return Math.round((this.scale / this._fitScale('width')) * 100); }

  _anchorAt(clientX, clientY) {
    const hit = this.pageAt(clientX, clientY, true);
    if (!hit) return null;
    return { index: hit.index, nx: hit.nx, ny: hit.ny, clientX, clientY };
  }

  _anchorAtViewerCenter() {
    const r = this.viewerEl.getBoundingClientRect();
    return this._anchorAt(r.left + r.width / 2, r.top + r.height / 2);
  }

  _restoreAnchor(a) {
    if (!a) return;
    const p = this.pages[a.index];
    if (!p) return;
    const pr = p.el.getBoundingClientRect();
    const tx = pr.left + a.nx * pr.width;
    const ty = pr.top + a.ny * pr.height;
    this.viewerEl.scrollLeft += tx - a.clientX;
    this.viewerEl.scrollTop += ty - a.clientY;
  }

  _onResize() {
    const w = this.viewerEl.clientWidth, h = this.viewerEl.clientHeight;
    if (Math.abs(w - this._lastSize.w) < 2 && Math.abs(h - this._lastSize.h) < 2) return;
    this._lastSize = { w, h };
    clearTimeout(this._resizeT);
    this._resizeT = setTimeout(() => {
      if (!this.pages.length) return;
      const anchor = this._anchorAtViewerTop();
      if (this.fitMode) this.scale = this._fitScale(this.fitMode);
      this._layout();
      this._restoreAnchor(anchor);
      this._emit('scalechange');
    }, 120);
  }

  /** v1.9: keep a strip beside the page free (the docked pen bar) so it never covers document text. */
  setReserve(left, right) {
    left = Math.round(left); right = Math.round(right);
    if (left === this.reserve.left && right === this.reserve.right) return;
    this.reserve = { left, right };
    this.pagesEl.style.paddingLeft = left ? `calc(16px + ${left}px)` : '';
    this.pagesEl.style.paddingRight = right ? `calc(16px + ${right}px)` : '';
    if (!this.pages.length) return;
    // v1.9 QA: one re-layout for a reserve change and a size change arriving together (e.g. opening «សួរ AI»)
    this._lastSize = { w: -1, h: -1 };
    this._onResize();
  }

  _anchorAtViewerTop() {
    const r = this.viewerEl.getBoundingClientRect();
    return this._anchorAt(r.left + r.width / 2, r.top + 20);
  }

  // ---------------------------------------------------------------- pinch
  beginPinch(midX, midY) {
    const pr = this.pagesEl.getBoundingClientRect();
    this._pinch = { start: { x: midX, y: midY }, anchor: this._anchorAt(midX, midY), k: 1, mid: { x: midX, y: midY } };
    this.pagesEl.style.transformOrigin = `${midX - pr.left}px ${midY - pr.top}px`;
    this.pagesEl.style.willChange = 'transform';
  }

  updatePinch(k, midX, midY) {
    if (!this._pinch) return;
    const kk = clamp(this.scale * k, MIN_SCALE, MAX_SCALE) / this.scale;
    this._pinch.k = kk;
    this._pinch.mid = { x: midX, y: midY };
    const dx = midX - this._pinch.start.x, dy = midY - this._pinch.start.y;
    this.pagesEl.style.transform = `translate(${dx}px, ${dy}px) scale(${kk})`;
  }

  endPinch() {
    const pz = this._pinch;
    if (!pz) return;
    this._pinch = null;
    this.pagesEl.style.transform = '';
    this.pagesEl.style.willChange = '';
    this.fitMode = null;
    this.scale = clamp(this.scale * pz.k, MIN_SCALE, MAX_SCALE);
    this._layout();
    if (pz.anchor) this._restoreAnchor({ ...pz.anchor, clientX: pz.mid.x, clientY: pz.mid.y });
    this._emit('scalechange');
  }

  get pinching() { return !!this._pinch; }

  // ------------------------------------------------------------ geometry
  /** Page under a client point. With `nearest`, falls back to the closest page. */
  pageAt(clientX, clientY, nearest = false) {
    let best = null, bestD = Infinity;
    // Binary search over vertically stacked pages.
    let lo = 0, hi = this.pages.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const r = this.pages[mid].el.getBoundingClientRect();
      if (clientY < r.top) hi = mid - 1;
      else if (clientY > r.bottom) lo = mid + 1;
      else { lo = mid; break; }
    }
    for (let i = Math.max(0, lo - 1); i <= Math.min(this.pages.length - 1, lo + 1); i++) {
      const r = this.pages[i].el.getBoundingClientRect();
      const inside = clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom;
      if (inside) return { index: i, nx: (clientX - r.left) / r.width, ny: (clientY - r.top) / r.height, rect: r };
      const dx = Math.max(r.left - clientX, 0, clientX - r.right);
      const dy = Math.max(r.top - clientY, 0, clientY - r.bottom);
      const d = Math.hypot(dx, dy);
      if (d < bestD) { bestD = d; best = { index: i, nx: (clientX - r.left) / r.width, ny: (clientY - r.top) / r.height, rect: r }; }
    }
    return nearest ? best : null;
  }

  clientToPage(index, clientX, clientY) {
    const r = this.pages[index].el.getBoundingClientRect();
    return { nx: (clientX - r.left) / r.width, ny: (clientY - r.top) / r.height };
  }

  /** Scroll so that a normalised rect on a page is visible (with margin). */
  ensureVisible(index, nrect) {
    const p = this.pages[index];
    if (!p) return;
    const vr = this.viewerEl.getBoundingClientRect();
    const pr = p.el.getBoundingClientRect();
    const top = pr.top + nrect.y0 * pr.height, bottom = pr.top + nrect.y1 * pr.height;
    const left = pr.left + nrect.x0 * pr.width, right = pr.left + nrect.x1 * pr.width;
    const m = 40;
    let dy = 0, dx = 0;
    if (bottom - top > vr.height - 2 * m) dy = top - vr.top - m;
    else if (top < vr.top + m) dy = top - vr.top - m;
    else if (bottom > vr.bottom - m) dy = bottom - vr.bottom + m;
    if (left < vr.left + m) dx = left - vr.left - m;
    else if (right > vr.right - m) dx = Math.min(right - vr.right + m, left - vr.left - m);
    if (dx || dy) this.viewerEl.scrollBy({ left: dx, top: dy, behavior: 'smooth' });
  }

  /** Current reading position (for the Back button). */
  getPosition() {
    const a = this._anchorAtViewerTop();
    return a ? { index: a.index, nx: a.nx, ny: a.ny, scale: this.scale, fitMode: this.fitMode } : null;
  }

  setPosition(pos) {
    if (!pos || !this.pages[pos.index]) return;
    if (Math.abs(pos.scale - this.scale) > 1e-6) { this.scale = pos.scale; this._layout(); this._emit('scalechange'); }
    this.fitMode = pos.fitMode;
    const r = this.viewerEl.getBoundingClientRect();
    this._restoreAnchor({ index: pos.index, nx: pos.nx, ny: pos.ny, clientX: r.left + r.width / 2, clientY: r.top + 20 });
    this._onScroll();
  }

  /** Jump so a normalised rect on a page sits ~30% from the top of the view. */
  scrollToRect(index, nrect, frac = 0.3) {
    const p = this.pages[index];
    if (!p) return;
    const vr = this.viewerEl.getBoundingClientRect();
    const pr = p.el.getBoundingClientRect();
    const top = pr.top + nrect.y0 * pr.height;
    this.viewerEl.scrollTop += top - vr.top - vr.height * frac;
    const left = pr.left + nrect.x0 * pr.width, right = pr.left + nrect.x1 * pr.width;
    if (left < vr.left || right > vr.right) this.viewerEl.scrollLeft += left - vr.left - 16;
    this._onScroll();
    this._scheduleRender();
  }

  goToPage(index) {
    const p = this.pages[clamp(index, 0, this.pages.length - 1)];
    if (!p) return;
    this.viewerEl.scrollTop += p.el.getBoundingClientRect().top - this.viewerEl.getBoundingClientRect().top - 10;
  }

  _onScroll() {
    if (!this.pages.length) return;
    const r = this.viewerEl.getBoundingClientRect();
    const hit = this.pageAt(r.left + r.width / 2, r.top + r.height * 0.4, true);
    if (hit && hit.index !== this.currentPage) {
      this.currentPage = hit.index;
      this._emit('pagechange');
    }
  }

  // ------------------------------------------------------------ rendering
  _setupObserver() {
    this._io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        const p = this.pages[+e.target.dataset.index];
        if (!p) continue;
        const was = p.near;
        p.near = e.isIntersecting;
        // v2.2: saved handwriting and highlights are drawn as soon as a page comes near the screen — not only once
        // its (slower) page image is ready. On a busy device the page image can take a second or more.
        if (p.near && !was) this._emit('near', { index: p.index });
      }
      this._scheduleRender();
    }, { root: this.viewerEl, rootMargin: IOS ? '80% 40% 80% 40%' : '120% 60% 120% 60%' });
    for (const p of this.pages) this._io.observe(p.el);
  }

  _scheduleRender() {
    if (this._renderQueued) return;
    this._renderQueued = true;
    requestAnimationFrame(() => { this._renderQueued = false; this._pump(); });
  }

  async _pump() {
    if (this._renderBusy || !this.pages.length) return;
    if (this.kind === 'html') {
      // HTML pages are live DOM: nothing to rasterise, only ink layers to (re)draw.
      for (const p of this.pages) {
        if (p.near && Math.abs(p.renderedScale - this.scale) > 1e-6) { p.renderedScale = this.scale; this._emit('rendered', { index: p.index }); }
        else if (!p.near && p.ink.width) { p.ink.width = 0; p.ink.height = 0; p.renderedScale = 0; }
      }
      return;
    }
    const nearIdx = this.pages.filter((p) => p.near).map((p) => p.index);
    // Free memory for pages far from view.
    if (nearIdx.length) {
      const lo = Math.min(...nearIdx) - KEEP_RENDERED_MARGIN, hi = Math.max(...nearIdx) + KEEP_RENDERED_MARGIN;
      for (const p of this.pages) {
        if ((p.index < lo || p.index > hi) && (p.canvas || p.ink.width)) this._unrender(p);
      }
    }
    const todo = this.pages
      .filter((p) => p.near && Math.abs(p.renderedScale - this.scale) > 1e-6)
      .sort((a, b) => Math.abs(a.index - this.currentPage) - Math.abs(b.index - this.currentPage));
    if (!todo.length) return;
    this._renderBusy = true;
    const doc = this.docId;
    try {
      await this._renderPage(todo[0], doc);
    } catch (err) {
      if (err && err.name !== 'RenderingCancelledException') console.warn('render failed', err && err.name);
    } finally {
      this._renderBusy = false;
      if (doc === this.docId) this._scheduleRender();
    }
  }

  async _renderPage(p, doc) {
    const scale = this.scale;
    if (this.kind === 'image') return this._renderImagePage(p, doc, scale);
    const page = await this.getPage(p.index);
    if (doc !== this.docId || !p.near) return;
    let outScale = scale * this.dpr;
    const vp0 = page.getViewport({ scale: outScale });
    const px = vp0.width * vp0.height;
    if (px > MAX_CANVAS_PIXELS) outScale *= Math.sqrt(MAX_CANVAS_PIXELS / px);
    const vp = page.getViewport({ scale: outScale });
    const canvas = document.createElement('canvas');
    canvas.className = 'pdf';
    canvas.width = Math.floor(vp.width);
    canvas.height = Math.floor(vp.height);
    const ctx = canvas.getContext('2d', { alpha: false });
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    p.task = page.render({ canvasContext: ctx, viewport: vp, annotationMode: pdfjsLib.AnnotationMode.ENABLE });
    try {
      await p.task.promise;
    } finally {
      p.task = null;
    }
    if (doc !== this.docId) { canvas.width = 0; return; }
    if (p.canvas) { p.canvas.width = 0; p.canvas.height = 0; p.canvas.remove(); }
    p.el.insertBefore(canvas, p.ink);
    p.canvas = canvas;
    p.renderedScale = scale;
    this._emit('rendered', { index: p.index });
  }

  _renderImagePage(p, doc, scale) {
    let k = scale * this.dpr;
    const px = p.wPts * k * p.hPts * k;
    if (px > MAX_CANVAS_PIXELS) k *= Math.sqrt(MAX_CANVAS_PIXELS / px);
    const canvas = document.createElement('canvas');
    canvas.className = 'pdf';
    canvas.width = Math.max(1, Math.floor(p.wPts * k));
    canvas.height = Math.max(1, Math.floor(p.hPts * k));
    const ctx = canvas.getContext('2d', { alpha: false });
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(p.bitmap, 0, 0, canvas.width, canvas.height);
    if (doc !== this.docId) { canvas.width = 0; return; }
    if (p.canvas) { p.canvas.width = 0; p.canvas.height = 0; p.canvas.remove(); }
    p.el.insertBefore(canvas, p.ink);
    p.canvas = canvas;
    p.renderedScale = scale;
    this._emit('rendered', { index: p.index });
  }

  _unrender(p) {
    if (p.task) { try { p.task.cancel(); } catch (_) { /* ignore */ } p.task = null; }
    if (p.canvas) { p.canvas.width = 0; p.canvas.height = 0; p.canvas.remove(); p.canvas = null; }
    p.ink.width = 0; p.ink.height = 0;
    p.renderedScale = 0;
    if (p.proxy && Math.abs(p.index - this.currentPage) > 6) { try { p.proxy.cleanup(); } catch (_) { /* ignore */ } p.proxy = null; }
  }

  /** Render a region of a page to a JPEG data (base64) for the AI. */
  async renderRegion(index, nrect, { maxSide = 1400, minWidth = 700, targetPtScale = 2.6, quality = 0.85 } = {}) {
    const p = this.pages[index];
    if (this.kind === 'html') return null; // text is exact for Word/ODT/RTF/TXT pages: no image needed
    if (this.kind === 'image') {
      const bw = p.bitmap.width, bh = p.bitmap.height;
      const sx = nrect.x0 * bw, sy = nrect.y0 * bh, sw = Math.max(4, (nrect.x1 - nrect.x0) * bw), sh = Math.max(4, (nrect.y1 - nrect.y0) * bh);
      let k = Math.min(1.6, maxSide / Math.max(sw, sh));
      if (sw * sh * k * k > 1_150_000) k = Math.sqrt(1_150_000 / (sw * sh));
      const c = document.createElement('canvas');
      c.width = Math.max(8, Math.round(sw * k)); c.height = Math.max(8, Math.round(sh * k));
      const cx = c.getContext('2d', { alpha: false });
      cx.fillStyle = '#fff'; cx.fillRect(0, 0, c.width, c.height);
      cx.drawImage(p.bitmap, sx, sy, sw, sh, 0, 0, c.width, c.height);
      const url = c.toDataURL('image/jpeg', quality);
      c.width = c.height = 0;
      return url.slice(url.indexOf(',') + 1);
    }
    const page = await this.getPage(index);
    const x0 = nrect.x0 * p.wPts, y0 = nrect.y0 * p.hPts;
    const w = Math.max(4, (nrect.x1 - nrect.x0) * p.wPts), h = Math.max(4, (nrect.y1 - nrect.y0) * p.hPts);
    let s = targetPtScale;
    if (w * s < minWidth) s = minWidth / w;
    if (Math.max(w, h) * s > maxSide) s = maxSide / Math.max(w, h);
    // Keep under ~1.15 MP (Claude's efficient image size).
    if (w * h * s * s > 1_150_000) s = Math.sqrt(1_150_000 / (w * h));
    const vp = page.getViewport({ scale: s, offsetX: -x0 * s, offsetY: -y0 * s });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(8, Math.round(w * s));
    canvas.height = Math.max(8, Math.round(h * s));
    const ctx = canvas.getContext('2d', { alpha: false });
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport: vp, annotationMode: pdfjsLib.AnnotationMode.ENABLE }).promise;
    const url = canvas.toDataURL('image/jpeg', quality);
    canvas.width = 0; canvas.height = 0;
    return url.slice(url.indexOf(',') + 1);
  }

  _emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }
}

export function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
