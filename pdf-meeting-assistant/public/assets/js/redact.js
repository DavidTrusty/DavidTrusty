// v2.6 secure redaction for sharing.
// The author marks areas on the pages of the open document (PDF, scan or photo). The export is a NEW file in which
// every page is a picture with the marked areas painted solid black before the picture is made — so the words under
// a mark are not in the file at all (no hidden text layer, no selectable text, no comments, no document properties
// from the original). The original document is never changed. After building the file the app opens it again and
// checks that it holds no text and no properties of the original, and reports what it found.
// Limits, stated to the user: the result is pictures (text can no longer be selected or searched); pen marks and
// notes are not included; Word / text documents are not supported here.
import { t, num } from './i18n.js';
import { pdfjsLib, pdfWorker } from './viewer.js';
import { makePdf } from './scanproc.js';
import { saveFile } from './scanner.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const MAX_PAGES = 300, PAGE_W = 1654;      // A4 at about 200 dpi

/** Paint the marks (normalised rectangles) solid black on a canvas; a small margin is added around each. Pure. */
export function burn(ctx, w, h, marks, pad = 2) {
  ctx.save(); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; ctx.fillStyle = '#000';
  for (const m of marks) {
    const x = Math.max(0, Math.floor(m.x0 * w) - pad), y = Math.max(0, Math.floor(m.y0 * h) - pad);
    ctx.fillRect(x, y, Math.min(w, Math.ceil(m.x1 * w) + pad) - x, Math.min(h, Math.ceil(m.y1 * h) + pad) - y);
  }
  ctx.restore();
}

export class Redactor {
  /** c: {viewer, dialog, actionSheet, toast, busy, importFiles(files), title(): string, onChange()} */
  constructor(c) { this.c = c; this.marks = []; this.active = false; this._drag = null; }

  start() {
    const v = this.c.viewer;
    if (this.active) return true;
    if (!v.pages.length || v.kind === 'html') { this.c.dialog({ title: t('rdTitle'), html: `<p>${esc(t('rdNotSupported'))}</p>`, cancel: null }); return false; }
    this.active = true; this.marks = []; this.key = this.c.key ? this.c.key() : null;
    document.getElementById('app').classList.add('redacting');
    const bar = document.createElement('div'); bar.id = 'redact-bar'; bar.className = 'redact-bar'; bar.setAttribute('role', 'toolbar');
    bar.innerHTML = `<b id="rd-count"></b><span class="muted rd-help">${esc(t('rdHelp'))}</span><span class="w-grow"></span>
      <button type="button" class="btn-secondary" id="rd-undo">${esc(t('rdUndo'))}</button><button type="button" class="btn-secondary" id="rd-cancel">${esc(t('cancel'))}</button>
      <button type="button" class="btn-primary" id="rd-export">${esc(t('rdExport'))}</button>`;
    document.body.appendChild(bar);
    bar.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; if (b.id === 'rd-undo') this.undo(); else if (b.id === 'rd-cancel') this.stop(); else if (b.id === 'rd-export') this.export(); });
    const el = v.pagesEl;
    this._down = (e) => {
      const pageEl = e.target.closest('.page'); if (!pageEl || (e.pointerType === 'mouse' && e.button !== 0)) return;
      const index = v.pages.findIndex((p) => p.el === pageEl); if (index < 0) return;
      e.preventDefault(); e.stopPropagation();
      const r = pageEl.getBoundingClientRect(), box = document.createElement('div'); box.className = 'redact-box';
      pageEl.appendChild(box);
      this._drag = { index, pageEl, r, box, x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height, id: e.pointerId };
      try { pageEl.setPointerCapture(e.pointerId); } catch (_) { /* not supported */ }
      this._place(this._drag, this._drag.x, this._drag.y);
    };
    this._move = (e) => { const d = this._drag; if (!d || e.pointerId !== d.id) return; e.preventDefault(); e.stopPropagation(); this._place(d, (e.clientX - d.r.left) / d.r.width, (e.clientY - d.r.top) / d.r.height); };
    this._up = (e) => {
      const d = this._drag; if (!d || e.pointerId !== d.id) return; e.preventDefault(); e.stopPropagation(); this._drag = null;
      const m = d.m;
      if (!m || (m.x1 - m.x0) * d.r.width < 6 || (m.y1 - m.y0) * d.r.height < 6) { d.box.remove(); return; }     // a tap is not a mark
      this.marks.push({ page: d.index, ...m, el: d.box }); this._count();
    };
    const opt = { capture: true, passive: false };
    el.addEventListener('pointerdown', this._down, opt); el.addEventListener('pointermove', this._move, opt);
    el.addEventListener('pointerup', this._up, opt); el.addEventListener('pointercancel', this._up, opt);
    this._count();
    if (this.c.onChange) this.c.onChange();
    return true;
  }
  _place(d, x, y) {
    const c = (v) => Math.min(1, Math.max(0, v));
    const m = { x0: c(Math.min(d.x, x)), y0: c(Math.min(d.y, y)), x1: c(Math.max(d.x, x)), y1: c(Math.max(d.y, y)) };
    d.m = m;
    Object.assign(d.box.style, { left: m.x0 * 100 + '%', top: m.y0 * 100 + '%', width: (m.x1 - m.x0) * 100 + '%', height: (m.y1 - m.y0) * 100 + '%' });
  }
  /** Add a mark from code (tests, and later: marks from a search). */
  add(page, x0, y0, x1, y1) {
    const p = this.c.viewer.pages[page]; if (!this.active || !p) return;
    const box = document.createElement('div'); box.className = 'redact-box'; p.el.appendChild(box);
    const d = { box, x: x0, y: y0 }; this._place(d, x1, y1);
    this.marks.push({ page, ...d.m, el: box }); this._count();
  }
  /** Called when the open document may have changed: marks belong to one document only. */
  check() { if (this.active && this.c.key && this.c.key() !== this.key) this.stop(); }
  undo() { const m = this.marks.pop(); if (m && m.el) m.el.remove(); this._count(); }
  _count() { const el = $('rd-count'); if (el) el.textContent = t('rdCount', { n: num(this.marks.length) }); const ex = $('rd-export'); if (ex) ex.disabled = !this.marks.length; }
  stop() {
    if (!this.active) return;
    const el = this.c.viewer.pagesEl, opt = { capture: true };
    el.removeEventListener('pointerdown', this._down, opt); el.removeEventListener('pointermove', this._move, opt);
    el.removeEventListener('pointerup', this._up, opt); el.removeEventListener('pointercancel', this._up, opt);
    for (const m of this.marks) if (m.el) m.el.remove();
    document.querySelectorAll('.redact-box').forEach((b) => b.remove());
    this.marks = []; this.active = false; this._drag = null;
    const bar = $('redact-bar'); if (bar) bar.remove();
    document.getElementById('app')?.classList.remove('redacting');
    if (this.c.onChange) this.c.onChange();
  }

  /** Every page as a picture with its marks painted black → an image-only PDF. */
  async build(onPage) {
    const v = this.c.viewer, out = [];
    for (let i = 0; i < v.pages.length; i++) {
      const p = v.pages[i], canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d', { alpha: false });
      if (v.kind === 'image') {
        const k = Math.min(1, 2200 / Math.max(p.bitmap.width, p.bitmap.height));
        canvas.width = Math.max(8, Math.round(p.bitmap.width * k)); canvas.height = Math.max(8, Math.round(p.bitmap.height * k));
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(p.bitmap, 0, 0, canvas.width, canvas.height);
      } else {
        const page = await v.getPage(i), s = Math.min(PAGE_W / p.wPts, 2600 / p.hPts);
        const vp = page.getViewport({ scale: s });
        canvas.width = Math.max(8, Math.round(vp.width)); canvas.height = Math.max(8, Math.round(vp.height));
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvasContext: ctx, viewport: vp, annotationMode: pdfjsLib.AnnotationMode.DISABLE }).promise;   // comments and form fields of the original are left out
      }
      burn(ctx, canvas.width, canvas.height, this.marks.filter((m) => m.page === i));
      const blob = await new Promise((res) => canvas.toBlob(res, 'image/jpeg', 0.86));
      out.push({ jpeg: new Uint8Array(await blob.arrayBuffer()), w: canvas.width, h: canvas.height });
      canvas.width = canvas.height = 0;
      if (onPage) onPage(i + 1, v.pages.length);
    }
    return makePdf(out, { title: '' });
  }
  /** Open the finished file again and look for anything that should not be there. */
  async verify(bytes) {
    const pdf = await pdfjsLib.getDocument({ worker: pdfWorker(), data: bytes.slice(), isEvalSupported: false, isImageDecoderSupported: false }).promise;
    let textItems = 0, annots = 0;
    try {
      for (let n = 1; n <= pdf.numPages; n++) {
        const page = await pdf.getPage(n);
        textItems += (await page.getTextContent()).items.filter((x) => (x.str || '').trim()).length;
        annots += (await page.getAnnotations()).length;
      }
      const md = await pdf.getMetadata().catch(() => ({ info: {} })), info = md.info || {};
      const props = ['Title', 'Author', 'Subject', 'Keywords', 'Creator', 'CreationDate', 'ModDate'].filter((k) => info[k] && String(info[k]).trim());
      return { pages: pdf.numPages, textItems, annots, props, xmp: !!md.metadata, ok: textItems === 0 && annots === 0 && props.length === 0 && !md.metadata };
    } finally { try { await pdf.destroy(); } catch (_) { /* ignore */ } }
  }
  async export() {
    const v = this.c.viewer;
    if (!this.marks.length) return;
    if (v.pages.length > MAX_PAGES) return this.c.dialog({ title: t('rdTitle'), html: `<p>${esc(t('rdTooMany', { n: num(v.pages.length), max: num(MAX_PAGES) }))}</p>`, cancel: null });
    const pagesMarked = new Set(this.marks.map((m) => m.page)).size;
    const r = await this.c.dialog({ title: t('rdTitle'), ok: t('rdMake'), html: `<p>${esc(t('rdConfirm', { n: num(this.marks.length), p: num(pagesMarked), all: num(v.pages.length) }))}</p><p class="muted">${esc(t('rdLimits'))}</p>` });
    if (!r.ok) return;
    let bytes, check;
    this.c.busy(true, t('rdWorking'));
    try { bytes = await this.build(); check = await this.verify(bytes); }
    catch (_) { this.c.busy(false); return this.c.dialog({ title: t('rdTitle'), html: `<p>${esc(t('rdFailed'))}</p>`, cancel: null }); }
    this.c.busy(false);
    this.last = { bytes, check };
    if (!check.ok) return this.c.dialog({ title: t('rdTitle'), html: `<p class="k-warn">${esc(t('rdCheckBad'))}</p>`, cancel: null });   // never hand out a file that failed its own check
    const name = `${(this.c.title() || 'document').replace(/[\\/:*?"<>|\u0000-\u001F]+/g, ' ').trim().slice(0, 70)} (${t('rdSuffix')}).pdf`;
    await this.c.dialog({ title: t('rdDone'), cancel: null, html: `<div id="rd-report"><p>${esc(t('rdReport', { p: num(check.pages), kb: num(Math.round(bytes.length / 1024)) }))}</p>
      <ul><li>${esc(t('rdChkText'))}</li><li>${esc(t('rdChkProps'))}</li><li>${esc(t('rdChkOrig'))}</li></ul><p class="muted">${esc(t('rdLook'))}</p></div>` });
    const blob = new Blob([bytes], { type: 'application/pdf' });
    const k = await this.c.actionSheet(t('rdDone'), [['file', t('rdSave')], ...(this.c.importFiles ? [['lib', t('rdSaveLib')]] : [])], name);
    if (k === 'file') await saveFile(blob, name);
    else if (k === 'lib') this.c.importFiles([new File([blob], name, { type: 'application/pdf' })]);
    else return;                       // closed without choosing: the marks stay, nothing was saved
    this.stop();
  }
}
