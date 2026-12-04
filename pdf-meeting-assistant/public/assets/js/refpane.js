// v2.4 multi-document reading: a second saved document shown beside the open one, read-only, with its own zoom and
// page position. The first document keeps all its tools (pen, AI, notes); the second is for reading and reference.
// On narrow screens the second document covers the first and a button switches between them.
// Nothing is sent anywhere by this pane; it reads the encrypted copy kept on the device.
import { Viewer } from './viewer.js';
import { prepareDocument, prepareImage } from './docsource.js';
import { t, num } from './i18n.js';

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const KEY = 'mas.ref.w';

export class RefPane {
  /** c: {workspace (element), before (element the pane is inserted before), library, toast, askBoth(id)|null, onChange()} */
  constructor(c) { this.c = c; this.el = null; this.viewer = null; this.docId = null; this.title = ''; }
  get isOpen() { return !!this.el; }

  _build() {
    const el = document.createElement('aside');
    el.className = 'refpane'; el.id = 'refpane'; el.setAttribute('aria-label', t('refLabel'));
    el.innerHTML = `<div class="ref-split" id="ref-split" role="separator" aria-orientation="vertical" tabindex="0" aria-label="${esc(t('refResize'))}"></div>
      <div class="ref-body"><header class="ref-head">
        <button type="button" class="ref-btn ref-back" id="ref-back" aria-label="${esc(t('refBack'))}">‹</button>
        <b class="ref-title" id="ref-title"></b><span class="lib-badge" title="${esc(t('refReadOnlyNote'))}">${esc(t('refReadOnly'))}</span>
        <span class="ref-page" id="ref-page" aria-live="polite"></span>
        <button type="button" class="ref-btn" id="ref-zout" aria-label="${esc(t('zoomOut'))}">−</button>
        <button type="button" class="ref-btn" id="ref-fit" aria-label="${esc(t('refFit'))}">↔</button>
        <button type="button" class="ref-btn" id="ref-zin" aria-label="${esc(t('zoomIn'))}">＋</button>
        <button type="button" class="btn-secondary ref-ask" id="ref-ask" hidden>${esc(t('refAskBoth'))}</button>
        <button type="button" class="ref-btn" id="ref-close" aria-label="${esc(t('refClose'))}">×</button>
      </header>
      <div class="viewer ref-viewer" id="ref-viewer" tabindex="0"><div class="pages" id="ref-pages"></div></div></div>`;
    this.c.workspace.insertBefore(el, this.c.before);
    const chip = document.createElement('button');
    chip.type = 'button'; chip.className = 'ref-chip'; chip.id = 'ref-chip'; chip.hidden = true;
    this.c.workspace.appendChild(chip);
    this.el = el; this.chip = chip;
    const w = Number(localStorage.getItem(KEY));
    if (w >= 240) el.style.flexBasis = Math.min(w, Math.round(this.c.workspace.clientWidth * 0.7)) + 'px';
    this.viewer = new Viewer(el.querySelector('#ref-viewer'), el.querySelector('#ref-pages'));
    this.viewer.addEventListener('pagechange', () => this._page());
    this.viewer.addEventListener('scalechange', () => this._page());
    el.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      const v = this.viewer, r = v.viewerEl.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      if (b.id === 'ref-close') this.close();
      else if (b.id === 'ref-zin') v.setScale(v.scale * 1.2, cx, cy);
      else if (b.id === 'ref-zout') v.setScale(v.scale / 1.2, cx, cy);
      else if (b.id === 'ref-fit') v.setScale(v._fitScale('width'), cx, cy, 'width');
      else if (b.id === 'ref-ask' && this.c.askBoth) this.c.askBoth(this.docId);
      else if (b.id === 'ref-back') this.minimise(true);
    });
    chip.addEventListener('click', () => this.minimise(false));
    // Ctrl + wheel zooms this pane only
    el.querySelector('#ref-viewer').addEventListener('wheel', (e) => { if (!e.ctrlKey) return; e.preventDefault(); this.viewer.setScale(this.viewer.scale * (e.deltaY < 0 ? 1.1 : 1 / 1.1), e.clientX, e.clientY); }, { passive: false });
    // drag (or arrow keys on) the divider to resize
    const split = el.querySelector('#ref-split');
    const setW = (w) => { const max = Math.round(this.c.workspace.clientWidth * 0.7); const v = Math.max(240, Math.min(max, Math.round(w))); el.style.flexBasis = v + 'px'; try { localStorage.setItem(KEY, String(v)); } catch (_) { /* private mode */ } };
    split.addEventListener('pointerdown', (e) => {
      e.preventDefault(); split.setPointerCapture(e.pointerId);
      const right = el.getBoundingClientRect().right;
      const move = (ev) => setW(right - ev.clientX);
      const up = () => { split.removeEventListener('pointermove', move); split.removeEventListener('pointerup', up); split.removeEventListener('pointercancel', up); };
      split.addEventListener('pointermove', move); split.addEventListener('pointerup', up); split.addEventListener('pointercancel', up);
    });
    split.addEventListener('keydown', (e) => { if (e.key === 'ArrowLeft') setW(el.getBoundingClientRect().width + 40); else if (e.key === 'ArrowRight') setW(el.getBoundingClientRect().width - 40); });
  }
  _page() { const p = this.el && this.el.querySelector('#ref-page'); if (p && this.viewer) p.textContent = this.viewer.pageCount ? `${num(this.viewer.currentPage + 1)} / ${num(this.viewer.pageCount)} · ${num(this.viewer.zoomPercent)}%` : ''; }
  minimise(on) { if (!this.el) return; this.el.classList.toggle('min', on); this.chip.hidden = !on; this.chip.textContent = '⧉ ' + this.title; }

  /** Show a saved document beside the open one. Returns true when it is showing. */
  async open(id) {
    const lib = this.c.library;
    if (!lib.active) return false;
    const meta = lib.all.find((d) => d.id === id);
    if (!meta) return false;
    if (meta.remote) { this.c.toast(t('refNeedDownload'), 6000); return false; }
    if (!this.el) this._build();
    this.minimise(false);
    this.el.classList.add('loading');
    const my = this._seq = (this._seq || 0) + 1;
    try {
      const { doc, files } = await lib.vault.loadFiles(id);
      const outs = files.filter((f) => f.role !== 'src');
      if (!outs.length) throw new Error('empty');
      if (doc.scan || doc.kind === 'image') {
        const pages = [];
        for (const f of outs) pages.push(await prepareImage(new File([f.blob], f.name, { type: f.type }), (f.info && f.info.rotate) || 0, doc.scan ? 2600 : 2200));
        if (my !== this._seq || !this.el) return false;
        this.viewer.openPages({ type: 'image', pages });
      } else {
        const file = new File([outs[0].blob], outs[0].name || doc.name, { type: outs[0].type });
        const src = await prepareDocument(file, doc.kind);
        if (my !== this._seq || !this.el) return false;
        if (src.type === 'pdf') await this.viewer.open(new Uint8Array(src.data.slice(0)));
        else this.viewer.openPages(src);
      }
      this.docId = id; this.title = doc.title || doc.name || '';
      this.el.querySelector('#ref-title').textContent = this.title;
      this.el.querySelector('#ref-ask').hidden = !this.c.askBoth;
      this._page();
      if (this.c.onChange) this.c.onChange();
      return true;
    } catch (e) {
      if (my === this._seq) { this.c.toast(t(e && e.name === 'PasswordException' ? 'refPassword' : 'refFailed'), 6000); this.close(); }
      return false;
    } finally { if (this.el) this.el.classList.remove('loading'); }
  }

  close() {
    this._seq = (this._seq || 0) + 1;
    if (this.viewer) { try { this.viewer.close(); this.viewer._ro.disconnect(); } catch (_) { /* ignore */ } }
    if (this.el) this.el.remove();
    if (this.chip) this.chip.remove();
    this.el = null; this.chip = null; this.viewer = null; this.docId = null; this.title = '';
    if (this.c.onChange) this.c.onChange();
  }
}
