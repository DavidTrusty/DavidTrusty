// Built-in document scanner (v1.4): live rear camera with edge detection, capture,
// automatic crop + perspective correction, enhancement modes, manual corners,
// multi-page review, PDF export. Everything runs on the device; nothing is sent
// anywhere and no AI is used. Pages live in memory only (cleared with the document).
import { detectDocument, warpPerspective, enhance, estimateSkew, rotate, rotate90, makePdf, orderQuad, makeImage } from './scanproc.js';
import { detect, decodeImage } from './docsource.js';
import { t, num } from './i18n.js';

const $ = (id) => document.getElementById(id);
const MAX_SRC = 3200;          // longest side kept from the camera photo
const MAX_OUT = 2600;          // longest side of a processed page (small Khmer text stays legible)
const LIVE_W = 320;            // live edge-detection working size
let nextId = 1;

export class Scanner {
  /**
   * @param {object} o
   * @param {(pages: object[]) => Promise<void>} o.onOpen  open the finished pages in the viewer
   * @param {Function} o.dialog  app dialog
   * @param {Function} o.toast   app toast
   */
  constructor({ onOpen, dialog, toast }) {
    this.onOpen = onOpen; this.dialog = dialog; this.toast = toast;
    this.root = $('scanner');
    this.video = $('sc-video');
    this.overlay = $('sc-overlay');
    this.pages = [];             // confirmed pages
    this.cur = null;             // page being edited
    this.replaceIndex = -1;      // retake target
    this.stream = null;
    this.devices = [];
    this.deviceIndex = 0;
    this.torchOn = false;
    this.liveQuad = null;
    this._liveTimer = 0;
    this._bind();
  }

  get active() { return !this.root.hidden; }

  // ------------------------------------------------------------------ open / close
  /** Open the scanner. With existing pages (a scanned document is open) start in the review. */
  async open(existing = null) {
    if (existing && existing.length) {
      this.pages = existing.slice();
      this.root.hidden = false;
      document.body.classList.add('scanning');
      // pages restored from the library have no preview yet
      if (this.pages.some((p) => !p.thumb)) { this._busy(true, t('scanProcessing')); for (const p of this.pages) await hydrate(p); this._busy(false); }
      this._view('review');
      return;
    }
    this.pages = [];
    this.suspended = false;
    this.root.hidden = false;
    document.body.classList.add('scanning');
    await this._toCamera();
  }

  close() {
    this._stopCamera();
    this.root.hidden = true;
    document.body.classList.remove('scanning');
    this._dropCur();
  }

  /** Screen lock: camera off and scanner hidden, but pages already scanned are kept for resume(). */
  suspend() {
    if (!this.active) return;
    this.suspended = this.pages.length > 0;
    this.replaceIndex = -1;
    this.close();
  }
  /** After unlocking: return to the review of the pages scanned before the lock. */
  resume() {
    if (!this.suspended || !this.pages.length) { this.suspended = false; return false; }
    this.suspended = false;
    this.root.hidden = false;
    document.body.classList.add('scanning');
    this._view('review');
    return true;
  }

  /** Forget everything (sign-out, lock wipe, new document). */
  wipe() {
    this.close();
    for (const p of this.pages) revoke(p);
    this.pages = [];
  }

  _view(name) {
    for (const v of ['cam', 'edit', 'review']) $(`sc-${v}`).hidden = v !== name;
    this.view = name;
    if (name !== 'cam') this._stopCamera();
    if (name === 'review') this._renderReview();
  }

  // ------------------------------------------------------------------ camera
  async _toCamera() {
    this._view('cam');
    $('sc-count').textContent = this.pages.length ? num(this.pages.length) : '';
    $('sc-done').hidden = !this.pages.length;
    $('sc-thumb').hidden = !this.pages.length;
    if (this.pages.length) $('sc-thumb').src = this.pages[this.pages.length - 1].thumb;
    await this._startCamera();
  }

  async _startCamera() {
    $('sc-nocam').hidden = true;
    $('sc-shutter').hidden = false;
    $('sc-status').textContent = t('scanStarting');
    const md = navigator.mediaDevices;
    if (!md || !md.getUserMedia || !window.isSecureContext) { this._noCamera('unsupported'); return; }
    try {
      const want = this.devices[this.deviceIndex];
      const video = want
        ? { deviceId: { exact: want.deviceId }, width: { ideal: 3840 }, height: { ideal: 2160 } }
        : { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } };
      this.stream = await md.getUserMedia({ audio: false, video });
    } catch (err) {
      this._noCamera(err && (err.name === 'NotAllowedError' || err.name === 'SecurityError') ? 'denied' : err && (err.name === 'NotFoundError' || err.name === 'OverconstrainedError') ? 'nocamera' : 'failed', err);
      return;
    }
    if (!this.active || this.view !== 'cam') { this._stopCamera(); return; }
    const track = this.stream.getVideoTracks()[0];
    await this._pickBackCamera(track);
    const tr = this.stream.getVideoTracks()[0];
    this.video.srcObject = this.stream;
    try { await this.video.play(); } catch (_) { /* autoplay with muted+playsinline normally works */ }
    // continuous autofocus where supported (many Android phones)
    try { const caps = tr.getCapabilities ? tr.getCapabilities() : {}; if (caps.focusMode && caps.focusMode.includes('continuous')) await tr.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }); } catch (_) { /* optional */ }
    const caps = tr.getCapabilities ? tr.getCapabilities() : {};
    $('sc-torch').hidden = !caps.torch;
    this.torchOn = false; $('sc-torch').setAttribute('aria-pressed', 'false');
    $('sc-switch').hidden = this.devices.length < 2;
    $('sc-status').textContent = t('scanFinding');
    this._startLive();
  }

  /**
   * Samsung and other phones with several rear lenses: `facingMode: environment` may give
   * the ultra-wide or telephoto lens, which focuses badly up close. Prefer the main rear
   * camera ("camera2 0" / "back camera" without "wide"/"tele" in its label).
   */
  async _pickBackCamera(track) {
    try {
      const all = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
      const back = all.filter((d) => /back|rear|environment|後|arrière|trasera/i.test(d.label));
      this.devices = back.length ? back : all.filter((d) => !/front|user|facetime/i.test(d.label));
      if (this.devices.length < 2 || this._pickedOnce) return;
      this._pickedOnce = true;
      const label = (track.label || '').toLowerCase();
      const main = this.devices.find((d) => /camera2 0\b|camera 0\b/.test(d.label.toLowerCase())) ||
        this.devices.find((d) => !/wide|ultra|tele|zoom|macro|depth/i.test(d.label));
      const mainIdx = main ? this.devices.indexOf(main) : -1;
      if (main && main.label.toLowerCase() !== label) {
        // Release the first lens, then open the main one; if that fails, reopen the default.
        const old = this.stream;
        for (const tr of old.getTracks()) tr.stop();
        try {
          this.stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { deviceId: { exact: main.deviceId }, width: { ideal: 3840 }, height: { ideal: 2160 } } });
          this.deviceIndex = mainIdx;
        } catch (_) {
          this.stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } } });
        }
      } else if (mainIdx >= 0) this.deviceIndex = mainIdx;
    } catch (_) { /* keep the first stream */ }
  }

  _noCamera(reason, err) {
    this._stopCamera();
    $('sc-nocam').hidden = false;
    $('sc-shutter').hidden = true;
    $('sc-status').textContent = '';
    $('sc-nocam-msg').innerHTML = t({ denied: 'scanDenied', unsupported: 'scanUnsupported', nocamera: 'scanNoCamera' }[reason] || 'scanCamFailed');
    if (err && window.__masDebugScan) console.warn('camera', err);
  }

  _stopCamera() {
    clearInterval(this._liveTimer); this._liveTimer = 0;
    if (this.stream) { for (const tr of this.stream.getTracks()) { try { tr.stop(); } catch (_) { /* ignore */ } } }
    this.stream = null;
    if (this.video) { try { this.video.pause(); } catch (_) { /* ignore */ } this.video.srcObject = null; }
    this.liveQuad = null;
    this._drawLive();
  }

  async _toggleTorch() {
    const tr = this.stream && this.stream.getVideoTracks()[0];
    if (!tr) return;
    try {
      await tr.applyConstraints({ advanced: [{ torch: !this.torchOn }] });
      this.torchOn = !this.torchOn;
      $('sc-torch').setAttribute('aria-pressed', String(this.torchOn));
    } catch (_) { this.toast(t('scanTorchFailed')); }
  }

  async _switchCamera() {
    if (this.devices.length < 2) return;
    this.deviceIndex = (this.deviceIndex + 1) % this.devices.length;
    this._stopCamera();
    await this._startCamera();
  }

  // ------------------------------------------------------------------ live edge overlay
  _startLive() {
    clearInterval(this._liveTimer);
    const c = document.createElement('canvas');
    const ctx = c.getContext('2d', { willReadFrequently: true });
    this._liveTimer = setInterval(() => {
      const v = this.video;
      if (!v.videoWidth || document.hidden) return;
      const s = LIVE_W / Math.max(v.videoWidth, v.videoHeight);
      c.width = Math.round(v.videoWidth * s); c.height = Math.round(v.videoHeight * s);
      ctx.drawImage(v, 0, 0, c.width, c.height);
      const img = ctx.getImageData(0, 0, c.width, c.height);
      const r = detectDocument({ data: img.data, width: c.width, height: c.height }, { work: LIVE_W });
      this.liveQuad = r.confidence > 0.3 ? r.quad.map(([x, y]) => [x / c.width, y / c.height]) : null;
      $('sc-status').textContent = this.liveQuad ? t('scanFound') : t('scanFinding');
      this._drawLive();
    }, 280);
  }

  _drawLive() {
    const cv = this.overlay, v = this.video;
    if (!cv) return;
    const r = cv.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr);
    const ctx = cv.getContext('2d');
    ctx.clearRect(0, 0, cv.width, cv.height);
    if (!this.liveQuad || !v.videoWidth) return;
    // the video is shown with object-fit: contain
    const k = Math.min(r.width / v.videoWidth, r.height / v.videoHeight);
    const w = v.videoWidth * k, h = v.videoHeight * k, ox = (r.width - w) / 2, oy = (r.height - h) / 2;
    ctx.save(); ctx.scale(dpr, dpr);
    ctx.beginPath();
    this.liveQuad.forEach(([x, y], i) => (i ? ctx.lineTo(ox + x * w, oy + y * h) : ctx.moveTo(ox + x * w, oy + y * h)));
    ctx.closePath();
    ctx.fillStyle = 'rgba(37, 99, 235, 0.18)'; ctx.fill();
    ctx.lineWidth = 3; ctx.strokeStyle = '#3b82f6'; ctx.stroke();
    ctx.restore();
  }

  // ------------------------------------------------------------------ capture
  async _capture() {
    const v = this.video;
    if (!this.stream || !v.videoWidth) return;
    $('sc-shutter').disabled = true;
    flash(this.root);
    let blob = null;
    const tr = this.stream.getVideoTracks()[0];
    // Full-resolution still photo where the browser offers it (Android Chrome); else the video frame.
    if (typeof window.ImageCapture === 'function' && !window.__masNoTakePhoto) {
      try {
        const ic = new window.ImageCapture(tr);
        blob = await withTimeout(ic.takePhoto(this.torchOn ? { fillLightMode: 'flash' } : {}), 4000);
        if (blob && blob.size < 20_000) blob = null;          // some devices return a tiny preview
      } catch (_) { blob = null; }
    }
    let bmp;
    if (blob) { try { bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' }); } catch (_) { bmp = null; } }
    if (!bmp) bmp = await createImageBitmap(v);
    $('sc-shutter').disabled = false;
    await this._newPageFromBitmap(bmp, 'camera');
  }

  async _fromFiles(files) {
    const list = [...files].filter(Boolean);
    if (!list.length) return;
    this._busy(true, t('scanProcessing'));
    try {
      for (let i = 0; i < list.length; i++) {
        const kind = await detect(list[i]);
        const bmp = await decodeImage(list[i], kind === 'unknown' ? 'image' : kind);
        if (i < list.length - 1) {            // several photos at once: add them directly with auto crop
          const p = await this._makePage(bmp, 'photo');
          await this._process(p);
          this._confirm(p, true);
        } else await this._newPageFromBitmap(bmp, 'photo');
      }
    } catch (_) {
      this._busy(false);
      await this.dialog({ title: t('openFailed'), html: `<p>${t('imageFailed')}</p>`, cancel: null });
    }
  }

  async _makePage(bmp, source) {
    const k = Math.min(1, MAX_SRC / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close && bmp.close();
    const id = ctx.getImageData(0, 0, c.width, c.height);
    const src = { data: id.data, width: c.width, height: c.height };
    const srcBlob = await toBlob(c, 0.92);
    c.width = c.height = 0;
    const d = detectDocument(src);
    const p = { id: nextId++, source, srcBlob, srcW: src.width, srcH: src.height, quad: d.quad, auto: d.confidence > 0, method: d.method, rot: 0, skew: 0, mode: 'color', src };
    if (!p.auto) {
      // No page edges found: keep the whole photo but straighten the text lines.
      p.quad = [[0, 0], [src.width, 0], [src.width, src.height], [0, src.height]];
      p.skew = estimateSkew(src);
    }
    return p;
  }

  async _newPageFromBitmap(bmp, source) {
    this._busy(true, t('scanProcessing'));
    this._stopCamera();
    this._dropCur();
    this.cur = await this._makePage(bmp, source);
    await this._process(this.cur);
    this._busy(false);
    this._showEdit();
  }

  /** Warp + enhance a page; keeps the flattened image for fast mode changes while editing. */
  async _process(p, { keepFlat = true } = {}) {
    if (!p.src) p.src = await blobToImage(p.srcBlob);
    if (!p.flat) {
      let f = warpPerspective(p.src, orderQuad(p.quad), { maxSide: MAX_OUT });
      if (p.skew) f = rotate(f, -p.skew);
      p.flat = f;
    }
    let out = enhance(p.flat, p.mode);
    if (p.rot) out = rotate90(out, p.rot / 90);
    const c = imageToCanvas(out);
    if (p.outBlob) URL.revokeObjectURL(p.outUrl || '');
    p.outBlob = await toBlob(c, 0.9);
    p.outW = out.width; p.outH = out.height;
    p.outUrl = URL.createObjectURL(p.outBlob);
    p.thumb = thumbFromCanvas(c, 240);
    c.width = c.height = 0;
    if (!keepFlat) { p.flat = null; p.src = null; }
  }

  // ------------------------------------------------------------------ edit (result + corners)
  _showEdit() {
    const p = this.cur;
    this._view('edit');
    this._editCorners(false);
    $('sc-result').src = p.outUrl;
    for (const b of document.querySelectorAll('#sc-modes button')) b.setAttribute('aria-pressed', String(b.dataset.m === p.mode));
    $('sc-auto-msg').textContent = p.auto ? t('scanAutoCropped') : t('scanNoEdges');
    $('sc-original').setAttribute('aria-pressed', 'false');
    $('sc-confirm').textContent = this.replaceIndex >= 0 ? t('scanReplace', { n: num(this.replaceIndex + 1) }) : t('scanConfirm');
  }

  async _setMode(m) {
    const p = this.cur;
    if (!p || p.mode === m) return;
    p.mode = m;
    this._busy(true, t('scanProcessing'));
    await this._process(p);
    this._busy(false);
    this._showEdit();
  }

  async _rotate() {
    const p = this.cur; if (!p) return;
    p.rot = (p.rot + 90) % 360;
    this._busy(true, t('scanProcessing'));
    await this._process(p);
    this._busy(false);
    this._showEdit();
  }

  async _showOriginal() {
    const p = this.cur; if (!p) return;
    const on = $('sc-original').getAttribute('aria-pressed') !== 'true';
    $('sc-original').setAttribute('aria-pressed', String(on));
    if (on) { if (!p.srcUrl) p.srcUrl = URL.createObjectURL(p.srcBlob); $('sc-result').src = p.srcUrl; } else $('sc-result').src = p.outUrl;
  }

  /** Corner editor: four large handles over the original photo. */
  _editCorners(on) {
    $('sc-corners').hidden = !on;
    $('sc-resultwrap').hidden = on;
    $('sc-edit-main').hidden = on;
    $('sc-edit-corners').hidden = !on;
    if (!on) return;
    const p = this.cur;
    if (!p.srcUrl) p.srcUrl = URL.createObjectURL(p.srcBlob);
    const img = $('sc-photo');
    this._q = orderQuad(p.quad).map((a) => a.slice());
    const place = () => this._placeHandles();
    if (img.src !== p.srcUrl) { img.onload = place; img.src = p.srcUrl; } else place();
  }

  _photoBox() {
    const img = $('sc-photo'), r = img.getBoundingClientRect(), p = this.cur;
    const k = Math.min(r.width / p.srcW, r.height / p.srcH);
    const w = p.srcW * k, h = p.srcH * k;
    return { k, ox: (r.width - w) / 2, oy: (r.height - h) / 2, r };
  }

  _placeHandles() {
    const b = this._photoBox(), hs = document.querySelectorAll('#sc-corners .sc-h');
    this._q.forEach(([x, y], i) => { hs[i].style.left = (b.ox + x * b.k) + 'px'; hs[i].style.top = (b.oy + y * b.k) + 'px'; });
    const pts = this._q.map(([x, y]) => `${b.ox + x * b.k},${b.oy + y * b.k}`).join(' ');
    const svg = $('sc-quad');
    svg.setAttribute('viewBox', `0 0 ${b.r.width} ${b.r.height}`);
    svg.querySelector('polygon').setAttribute('points', pts);
  }

  _dragHandle(e) {
    const h = e.target.closest('.sc-h'); if (!h) return;
    e.preventDefault();
    const i = Number(h.dataset.i);
    h.setPointerCapture && h.setPointerCapture(e.pointerId);
    const p = this.cur;
    const move = (ev) => {
      const b = this._photoBox();
      const x = (ev.clientX - b.r.left - b.ox) / b.k, y = (ev.clientY - b.r.top - b.oy) / b.k;
      this._q[i] = [Math.max(0, Math.min(p.srcW, x)), Math.max(0, Math.min(p.srcH, y))];
      this._placeHandles();
      this._magnify(ev, b);
    };
    const up = () => { h.removeEventListener('pointermove', move); h.removeEventListener('pointerup', up); h.removeEventListener('pointercancel', up); $('sc-loupe').hidden = true; };
    h.addEventListener('pointermove', move);
    h.addEventListener('pointerup', up);
    h.addEventListener('pointercancel', up);
  }

  /** Magnifier above the finger while dragging a corner (the finger hides the corner). */
  _magnify(ev, b) {
    const l = $('sc-loupe'), img = $('sc-photo');
    l.hidden = false;
    const z = 2.5, size = 110;
    l.style.left = (ev.clientX - b.r.left - size / 2) + 'px';
    l.style.top = (ev.clientY - b.r.top - size - 40) + 'px';
    l.style.backgroundImage = `url("${img.src}")`;
    l.style.backgroundSize = `${b.r.width * z}px ${b.r.height * z}px`;
    // keep object-fit: contain geometry
    l.style.backgroundSize = `${this.cur.srcW * b.k * z}px ${this.cur.srcH * b.k * z}px`;
    const px = (ev.clientX - b.r.left - b.ox) * z, py = (ev.clientY - b.r.top - b.oy) * z;
    l.style.backgroundPosition = `${-(px - size / 2)}px ${-(py - size / 2)}px`;
  }

  async _applyCorners() {
    const p = this.cur;
    p.quad = orderQuad(this._q);
    p.skew = 0; p.flat = null; p.auto = true;
    this._busy(true, t('scanProcessing'));
    await this._process(p);
    this._busy(false);
    this._showEdit();
  }

  _resetCorners(full) {
    const p = this.cur;
    if (full) this._q = [[0, 0], [p.srcW, 0], [p.srcW, p.srcH], [0, p.srcH]];
    else { const d = detectDocument(p.src); this._q = orderQuad(d.quad); }
    this._placeHandles();
  }

  _confirm(p = this.cur, silent = false) {
    if (!p) return;
    p.flat = null; p.src = null;                          // free memory; srcBlob keeps the original
    if (this.replaceIndex >= 0) { revoke(this.pages[this.replaceIndex]); this.pages[this.replaceIndex] = p; this.replaceIndex = -1; }
    else this.pages.push(p);
    if (p === this.cur) this.cur = null;
    if (!silent) this.toast(t('scanAdded', { n: num(this.pages.length) }), 1600);
  }

  _dropCur() {
    if (this.cur && !this.pages.includes(this.cur)) revoke(this.cur);
    this.cur = null;
  }

  // ------------------------------------------------------------------ review
  _renderReview() {
    const list = $('sc-list');
    list.textContent = '';
    this.pages.forEach((p, i) => {
      const li = document.createElement('li');
      li.className = 'sc-item';
      li.dataset.i = String(i);
      li.innerHTML = `<img alt=""><span class="sc-num"></span>
        <span class="sc-btns"><button type="button" data-a="up" aria-label="Up">▲</button><button type="button" data-a="down" aria-label="Down">▼</button><button type="button" data-a="edit" aria-label="Edit">✎</button><button type="button" data-a="retake" aria-label="Retake">⟲</button><button type="button" data-a="del" aria-label="Delete">✕</button></span>`;
      li.querySelector('img').src = p.thumb;
      li.querySelector('.sc-num').textContent = `${t('page')} ${num(i + 1)}`;
      list.appendChild(li);
    });
    $('sc-review-title').textContent = t('scanReviewTitle', { n: num(this.pages.length) });
    $('sc-open').disabled = $('sc-pdf').disabled = !this.pages.length;
  }

  async _reviewAction(a, i) {
    const ps = this.pages;
    if (a === 'up' && i > 0) [ps[i - 1], ps[i]] = [ps[i], ps[i - 1]];
    if (a === 'down' && i < ps.length - 1) [ps[i + 1], ps[i]] = [ps[i], ps[i + 1]];
    if (a === 'del') {
      const r = await this.dialog({ title: t('scanDeleteTitle'), html: `<p>${t('scanDeleteBody', { n: num(i + 1) })}</p>`, ok: t('clearConfirm'), danger: true });
      if (!r.ok) return;
      revoke(ps[i]); ps.splice(i, 1);
    }
    if (a === 'retake') { this.replaceIndex = i; await this._toCamera(); return; }
    if (a === 'edit') {
      const p = ps[i];
      this.replaceIndex = i;
      this._busy(true, t('scanProcessing'));
      p.src = await blobToImage(p.srcBlob);
      this.cur = { ...p, id: nextId++, flat: null, outUrl: null, srcUrl: null };
      await this._process(this.cur);
      this._busy(false);
      this._showEdit();
      return;
    }
    this._renderReview();
  }

  async _open() {
    if (!this.pages.length) return;
    const pages = this.pages.slice();
    this.close();
    await this.onOpen(pages);
  }

  async exportPdf(pages = this.pages) {
    if (!pages.length) return;
    this._busy(true, t('scanMakingPdf'));
    try {
      const items = [];
      for (const p of pages) items.push({ jpeg: new Uint8Array(await p.outBlob.arrayBuffer()), w: p.outW, h: p.outH });
      const pdf = makePdf(items, { title: 'Scanned document' });
      const d = new Date();
      const name = `scan-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.pdf`;
      await saveFile(new Blob([pdf], { type: 'application/pdf' }), name);
      this.toast(t('scanPdfSaved'));
    } catch (_) { /* declined or failed */ }
    this._busy(false);
  }

  _busy(on, text) { $('sc-busy').hidden = !on; if (text) $('sc-busy-text').textContent = text; }

  // ------------------------------------------------------------------ events
  _bind() {
    $('sc-close').addEventListener('click', async () => {
      if (this.pages.length && this.view !== 'review') { this.replaceIndex = -1; this._dropCur(); this._view('review'); return; }
      if (this.pages.length) {
        const r = await this.dialog({ title: t('scanCloseTitle'), html: `<p>${t('scanCloseBody')}</p>`, ok: t('scanDiscard'), danger: true });
        if (!r.ok) return;
        for (const p of this.pages) revoke(p);
        this.pages = [];
      }
      this.close();
    });
    $('sc-shutter').addEventListener('click', () => this._capture());
    $('sc-torch').addEventListener('click', () => this._toggleTorch());
    $('sc-switch').addEventListener('click', () => this._switchCamera());
    $('sc-done').addEventListener('click', () => this._view('review'));
    $('sc-thumb').addEventListener('click', () => this._view('review'));
    $('sc-native-btn').addEventListener('click', () => $('sc-native').click());
    $('sc-retry').addEventListener('click', () => this._startCamera());
    for (const id of ['sc-native', 'sc-pick']) $(id).addEventListener('change', (e) => { const f = e.target.files; this._fromFiles(f).finally(() => { e.target.value = ''; }); });
    for (const id of ['sc-pick-btn', 'sc-pick-btn2']) $(id).addEventListener('click', () => $('sc-pick').click());
    $('sc-modes').addEventListener('click', (e) => { const b = e.target.closest('button[data-m]'); if (b) this._setMode(b.dataset.m); });
    $('sc-rotate').addEventListener('click', () => this._rotate());
    $('sc-original').addEventListener('click', () => this._showOriginal());
    $('sc-crop').addEventListener('click', () => this._editCorners(true));
    $('sc-corners-ok').addEventListener('click', () => this._applyCorners());
    $('sc-corners-cancel').addEventListener('click', () => this._editCorners(false));
    $('sc-corners-full').addEventListener('click', () => this._resetCorners(true));
    $('sc-corners-auto').addEventListener('click', () => this._resetCorners(false));
    $('sc-corners').addEventListener('pointerdown', (e) => this._dragHandle(e));
    $('sc-retake').addEventListener('click', () => { this._dropCur(); this._toCamera(); });
    $('sc-confirm').addEventListener('click', () => { const wasReplace = this.replaceIndex >= 0; this._confirm(); if (wasReplace) this._view('review'); else this._toCamera(); });
    $('sc-confirm-open').addEventListener('click', () => { this._confirm(); this._open(); });
    $('sc-add').addEventListener('click', () => { this.replaceIndex = -1; this._toCamera(); });
    $('sc-open').addEventListener('click', () => this._open());
    $('sc-pdf').addEventListener('click', () => this.exportPdf());
    $('sc-list').addEventListener('click', (e) => { const b = e.target.closest('button[data-a]'); if (!b) return; this._reviewAction(b.dataset.a, Number(b.closest('.sc-item').dataset.i)); });
    // Release the camera when the app goes to the background; resume when back.
    document.addEventListener('visibilitychange', () => {
      if (!this.active || this.view !== 'cam') return;
      if (document.hidden) this._stopCamera(); else this._startCamera();
    });
    window.addEventListener('pagehide', () => this._stopCamera());
    window.addEventListener('resize', () => { if (this.view === 'edit' && !$('sc-corners').hidden) this._placeHandles(); this._drawLive(); });
  }
}

// ------------------------------------------------------------------ helpers
/** Rebuild the derived fields (thumbnail, size) of a page loaded from the library. */
async function hydrate(p) {
  if (p.thumb && p.outW) return;
  const bmp = await createImageBitmap(p.outBlob);
  const c = document.createElement('canvas');
  c.width = bmp.width; c.height = bmp.height;
  c.getContext('2d').drawImage(bmp, 0, 0);
  bmp.close && bmp.close();
  p.outW = c.width; p.outH = c.height;
  p.thumb = thumbFromCanvas(c, 240);
  c.width = c.height = 0;
  if (!p.id) p.id = nextId++;
  if (!p.srcBlob) p.srcBlob = p.outBlob;
  if (!p.srcW) { const b2 = await createImageBitmap(p.srcBlob); p.srcW = b2.width; p.srcH = b2.height; b2.close && b2.close(); }
  if (!p.quad) p.quad = [[0, 0], [p.srcW, 0], [p.srcW, p.srcH], [0, p.srcH]];
  p.mode = p.mode || 'color'; p.rot = p.rot || 0; p.skew = p.skew || 0;
  if (p.auto === undefined) p.auto = true;
}
function revoke(p) {
  if (!p) return;
  for (const k of ['outUrl', 'srcUrl']) if (p[k]) { try { URL.revokeObjectURL(p[k]); } catch (_) { /* ignore */ } p[k] = null; }
  p.src = p.flat = null;
}
function withTimeout(promise, ms) { return Promise.race([promise, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]); }
function toBlob(canvas, q) { return new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('toBlob'))), 'image/jpeg', q)); }
function imageToCanvas(img) {
  const c = document.createElement('canvas');
  c.width = img.width; c.height = img.height;
  c.getContext('2d').putImageData(new ImageData(img.data instanceof Uint8ClampedArray ? img.data : new Uint8ClampedArray(img.data), img.width, img.height), 0, 0);
  return c;
}
function thumbFromCanvas(c, w) {
  const t = document.createElement('canvas');
  t.width = w; t.height = Math.round(w * c.height / c.width);
  t.getContext('2d').drawImage(c, 0, 0, t.width, t.height);
  const u = t.toDataURL('image/jpeg', 0.75);
  t.width = t.height = 0;
  return u;
}
async function blobToImage(blob) {
  const bmp = await createImageBitmap(blob);
  const c = document.createElement('canvas');
  c.width = bmp.width; c.height = bmp.height;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0);
  bmp.close && bmp.close();
  const d = ctx.getImageData(0, 0, c.width, c.height);
  c.width = c.height = 0;
  return makeImage(d.width, d.height, d.data);
}
function flash(root) { root.classList.add('sc-flash'); setTimeout(() => root.classList.remove('sc-flash'), 160); }
/** Save a generated file: host hook (preview viewer) or a normal download link. */
export async function saveFile(blob, name) {
  if (typeof globalThis.__masSaveFile === 'function') {
    if (await globalThis.__masSaveFile(blob, name)) return;
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
