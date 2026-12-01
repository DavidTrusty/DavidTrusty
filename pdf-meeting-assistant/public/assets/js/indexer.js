// Background document indexer: walks the pages after a PDF is opened, builds
// the local search index and outline, and reports progress. Runs in small
// slices so the reader never freezes. Everything stays on the device.

import * as D from './docindex.js';

export class Indexer extends EventTarget {
  constructor(viewer, getModel) {
    super();
    this.viewer = viewer;
    this.getModel = getModel;   // shared with the gesture feature (one text model per page)
    this.idx = D.createIndex();
    this.run = 0;
    this.running = false;
    this.paused = () => false;  // e.g. while the pen is drawing
    this.transcripts = new Map();
    this.pendingTranscripts = null;
  }

  reset() {
    this.transcripts = new Map();   // page -> paragraphs read by AI (paid for: kept with the document)
    this.pendingTranscripts = null;
    this.run++;
    this.idx = D.createIndex();
    this.running = false;
    this._emit('progress');
  }

  get total() { return this.viewer.pageCount; }
  get done() { return this.idx.done; }
  get complete() { return this.total > 0 && this.idx.done >= this.total; }

  /** Pages that could not be indexed locally (scanned / unreliable text), 0-based. */
  unreadablePages() {
    return this.idx.pages.map((e, i) => (e && (e.status === 'scanned' || e.status === 'unreadable') ? i : -1)).filter((i) => i >= 0);
  }

  async start() {
    const run = ++this.run;
    this.idx = D.createIndex();
    this.idx.fontNames = this.viewer.fontNames;
    this.idx.total = this.total;
    this.running = true;
    const t0 = performance.now();
    this._emit('progress');
    for (let i = 0; i < this.total; i++) {
      if (run !== this.run) return;
      while (this.paused() && run === this.run) await sleep(150);
      let entry;
      try {
        const model = await this.getModel(i);
        if (run !== this.run) return;
        entry = D.indexPage(model, i, this.idx.ids);
      } catch (_) {
        entry = { page: i, status: 'unreadable', reason: 'error', paras: [], toc: [] };
      }
      D.addPage(this.idx, entry);
      this.idx.done = i + 1;
      // Release PDF.js page resources for pages far from the reading position.
      const p = this.viewer.pages[i];
      if (p && !p.canvas && Math.abs(i - this.viewer.currentPage) > 6 && p.proxy) { try { p.proxy.cleanup(); } catch (_) { /* ignore */ } p.proxy = null; }
      if (i % 4 === 3 || i === this.total - 1) this._emit('progress');
      await sleep(0); // yield to the reader between pages
    }
    if (run !== this.run) return;
    this.running = false;
    this.idx.ms = Math.round(performance.now() - t0);
    // AI readings saved with the document are applied again (no new AI call).
    if (this.pendingTranscripts) { const list = this.pendingTranscripts; this.pendingTranscripts = null; for (const tr of list) { try { this.transcripts.set(tr.page, tr.paragraphs); const p = this.viewer.pages[tr.page]; if (p) D.addPage(this.idx, D.indexTranscribed(tr.paragraphs, tr.page, p.wPts, p.hPts, this.idx.ids)); } catch (_) { /* skip */ } } }
    this._emit('progress');
    this._emit('complete');
  }

  /** Replace a page's entry with Claude's transcription (scanned / unreadable pages). */
  addTranscription(page, paragraphs) {
    const p = this.viewer.pages[page];
    if (!p) return;
    this.transcripts.set(page, paragraphs);
    const entry = D.indexTranscribed(paragraphs, page, p.wPts, p.hPts, this.idx.ids);
    D.addPage(this.idx, entry);
    this._emit('progress');
    this._emit('complete');
  }

  serializeTranscripts() { return [...this.transcripts].map(([page, paragraphs]) => ({ page, paragraphs })); }
  search(query, opts) { return D.search(this.idx, query, opts); }
  toc() { return D.toc(this.idx); }

  _emit(type) { this.dispatchEvent(new CustomEvent(type)); }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
