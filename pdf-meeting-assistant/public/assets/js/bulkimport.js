// v2.2 — importing many documents at once, and reading their text afterwards (on this device).
//
// ImportQueue: files → library documents, one at a time. Each file is saved as soon as it is processed, so an
//   interruption loses at most the file in progress. Exact duplicates (SHA-256, computed here) of documents already
//   in the library or earlier in the same import are skipped (or kept, if chosen) — never merged or deleted.
//   Choosing the same files again continues an interrupted import: what was saved is recognised by its hash.
//   Errors are collected per file and never stop the rest.
// TextQueue: reads the text of saved documents that have none yet (PDF text layer, Word/ODT/RTF/DOC/TXT) and keeps
//   it encrypted on this device for suggestions, related documents and search. Pages with no text (scans, photos)
//   are counted as "needs OCR" — nothing is guessed. When on-device OCR is switched on (ocr.js), the caller's
//   extract() also reads those pages and returns r.ocr = {ocrAt, ocrPages, uncertain, ocrConf}, stored with the text.
//   Runs only while the library screen is showing, pauses otherwise. Nothing here sends anything over the network.
import { normFolder } from './docmeta.js';

export const MAX_FILE_BYTES = 200 * 1024 * 1024;
export const MAX_TEXT_PAGES = 400;
const SUPPORTED = new Set(['pdf', 'docx', 'doc', 'odt', 'rtf', 'txt', 'image', 'heic']);
// Between files: let the screen draw a frame (progress, Pause button — WebKit does not repaint between bare timer tasks);
// in a background tab, where frames are not drawn, a timer keeps the work going.
// At most one frame wait per ~50 ms of work, so a large import is not slowed to one file per frame.
let lastFrame = 0;
const tick = () => new Promise((r) => {
  const now = Date.now();
  if (now - lastFrame >= 50 && typeof requestAnimationFrame === 'function' && typeof document !== 'undefined' && !document.hidden) {
    requestAnimationFrame(() => { lastFrame = Date.now(); setTimeout(r, 0); });
  } else setTimeout(r, 0);
});

/** Library folder for a file: the chosen base folder + the file's own sub-folders when a folder was imported. */
export function folderFor(file, base = '') {
  const rel = String(file.webkitRelativePath || '');
  const dirs = rel ? rel.split('/').slice(0, -1) : [];
  return normFolder([base, ...dirs].filter(Boolean).join('/'));
}
export const titleOf = (name) => String(name || '').replace(/\.[^.]+$/, '') || String(name || '');

export class ImportQueue extends EventTarget {
  /**
   * deps: { detect(file) → kind, hash(file) → hex, existingHash(hex) → doc|null, save({file, kind, folder, sha}) → id }
   */
  constructor(deps) {
    super();
    this.d = deps;
    this.reset();
  }
  reset() {
    this.s = { total: 0, done: 0, saved: [], skipped: [], failed: [], current: '', running: false, paused: false, cancelled: false, startedAt: 0, endedAt: 0 };
  }
  get state() { return this.s; }
  _emit(type) { this.dispatchEvent(new CustomEvent(type, { detail: this.s })); }
  pause() { if (this.s.running) { this.s.paused = true; this._emit('progress'); } }
  resume() { if (this.s.paused) { this.s.paused = false; this._emit('progress'); if (this._wake) this._wake(); } }
  cancel() { this.s.cancelled = true; this.s.paused = false; if (this._wake) this._wake(); }

  /** items: [{file, folder}] · opts.duplicates: 'skip' (default) | 'keep' */
  async run(items, opts = {}) {
    if (this.s.running) throw new Error('busy');
    this.reset();
    const s = this.s;
    Object.assign(s, { total: items.length, running: true, startedAt: Date.now() });
    const seen = new Map();   // hash → name, within this import
    this._emit('progress');
    for (const it of items) {
      if (s.paused) await new Promise((r) => { this._wake = r; });
      this._wake = null;
      if (s.cancelled) break;
      const f = it.file;
      s.current = f.name;
      this._emit('progress');
      try {
        if (!f.size) throw Object.assign(new Error('empty'), { code: 'empty' });
        if (f.size > MAX_FILE_BYTES) throw Object.assign(new Error('too_big'), { code: 'too_big' });
        const kind = await this.d.detect(f);
        if (!SUPPORTED.has(kind)) throw Object.assign(new Error('unsupported'), { code: 'unsupported' });
        const sha = await this.d.hash(f);
        const dup = this.d.existingHash(sha);
        const dupName = dup ? (dup.title || dup.name) : seen.get(sha);
        if (dupName && opts.duplicates !== 'keep') {
          s.skipped.push({ name: f.name, dupOf: dupName });
        } else {
          const id = await this.d.save({ file: f, kind, folder: it.folder || '', sha });
          if (!id) throw Object.assign(new Error('save_failed'), { code: 'save_failed' });
          s.saved.push({ id, name: f.name, dupOf: dupName || '' });
        }
        seen.set(sha, f.name);
      } catch (e) {
        s.failed.push({ name: f.name, code: (e && e.code) || 'error' });
        // a full device stops the import: the remaining files would fail the same way
        if (e && (e.code === 'quota' || e.name === 'QuotaExceededError')) { s.cancelled = true; s.stoppedFull = true; }
      }
      s.done++;
      this._emit('progress');
      await tick();
    }
    s.running = false; s.current = ''; s.endedAt = Date.now();
    this._emit('done');
    return s;
  }
}

/** Plain text of a PDF (text layer only), page by page; pages with (almost) no text are reported. */
export async function pdfText(pdfjsLib, data, { maxPages = MAX_TEXT_PAGES, shouldStop = () => false, worker } = {}) {
  const task = pdfjsLib.getDocument({ worker, data, isEvalSupported: false, isImageDecoderSupported: false });
  const pdf = await task.promise;
  const out = [], empty = [];
  try {
    const n = Math.min(pdf.numPages, maxPages);
    for (let i = 1; i <= n; i++) {
      if (shouldStop()) break;
      const page = await pdf.getPage(i);
      const tc = await page.getTextContent();
      let s = '';
      for (const it of tc.items) s += (it.str || '') + (it.hasEOL ? '\n' : '');
      s = s.replace(/[ \t]+\n/g, '\n').replace(/\n{2,}/g, '\n').trim();   // a blank line separates PAGES in the stored text
      if (s.replace(/\s/g, '').length < 20) empty.push(i);
      out.push(s);
      page.cleanup();
      await tick();
    }
    return { text: out.join('\n\n'), pageTexts: out, pages: pdf.numPages, read: out.length, empty };
  } finally {
    try { await pdf.destroy(); } catch (_) { /* ignore */ }
  }
}

export class TextQueue extends EventTarget {
  /**
   * deps: { pending() → [id], load(id) → {doc, files}, extract(doc, file, stop) → {text, source, pages?, empty?, ocr?},
   *         store(id, text, source, info), canRun() → bool }
   */
  constructor(deps) {
    super();
    this.d = deps;
    this.s = { total: 0, done: 0, withText: 0, partial: 0, needsOcr: 0, ocrDocs: 0, uncertain: 0, failed: 0, running: false, cancelled: false };
  }
  get state() { return this.s; }
  _emit(type) { this.dispatchEvent(new CustomEvent(type, { detail: this.s })); }
  stop() { this.s.cancelled = true; }

  async run() {
    if (this.s.running) return this.s;
    const ids = await this.d.pending();
    this.s = { total: ids.length, done: 0, withText: 0, partial: 0, needsOcr: 0, ocrDocs: 0, uncertain: 0, failed: 0, running: true, cancelled: false };
    this._emit('progress');
    for (const id of ids) {
      if (this.s.cancelled || !this.d.canRun()) break;
      try {
        const { doc, files } = await this.d.load(id);
        const file = files.find((f) => f.role === 'file') || files.find((f) => f.role === 'out') || files[0];
        const r = file ? await this.d.extract(doc, file, () => this.s.cancelled || !this.d.canRun()) : { text: '', source: 'none' };
        if (this.s.cancelled || !this.d.canRun()) break;
        const has = r.text && r.text.replace(/\s/g, '').length >= 20;
        await this.d.store(id, has ? r.text : '', has ? r.source : 'none', { pages: r.pages || 0, empty: (r.empty || []).slice(0, 200), ...(r.ocr || {}) });
        if (has) this.s.withText++; else this.s.needsOcr++;
        if (has && r.empty && r.empty.length) this.s.partial++;     // some pages without text (e.g. a scanned annex)
        if (r.ocr && r.ocr.ocrPages && r.ocr.ocrPages.length) { this.s.ocrDocs++; this.s.uncertain += (r.ocr.uncertain || []).length; }
      } catch (_) {
        this.s.failed++;
      }
      this.s.done++;
      this._emit('progress');
      await tick();
    }
    this.s.running = false;
    this._emit('done');
    return this.s;
  }
}
