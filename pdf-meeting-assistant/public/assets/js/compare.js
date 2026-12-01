// v1.6 — Compare mode (ប្រៀបធៀប): mark passage A, then passage B, and get ONE
// structured comparison. No AI request is made until both passages are chosen,
// and both travel in a single request to api/compare.php.
//
// Each side keeps a reference to its document ({libId, title}) so that a later
// version can compare passages from two different documents; today both sides
// come from the open document.

import { t, num } from './i18n.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const r5 = (v) => Math.round(v * 1e5) / 1e5;

export class Compare {
  /**
   * @param ctx {viewer, input, panel, askStream, buildSide(side)=>Promise<payload>, docRef()=>{libId,title}|null,
   *   pageCount()=>number, locked()=>boolean, lockNow(), where(side)=>string, pushBack(), expandPanel(),
   *   registerRequest(id, r), unregisterRequest(id), changed(delay?), toast(msg), uid()=>string, leave()}
   */
  constructor(ctx) {
    Object.assign(this, ctx);
    this.reset();
    $('cmp-bar').addEventListener('click', (e) => this._onBar(e));
  }

  reset() {
    this.cur = { id: null, a: null, b: null };   // the comparison being prepared / shown in the bar
    this.status = 'a';                            // 'a' | 'b' | 'working' | 'waiting' | 'done' | 'error'
    this.target = null;                           // slot the next selection replaces ('a' | 'b'), when the user asked for it
    this.items = new Map();                       // id -> {id, a, b}   comparisons that have a card
    this.shown = null;                            // id of the finished comparison whose A/B marks are drawn
    this.queued = null;                           // card waiting for the network
    this.requestCount = 0;                        // comparison requests started (test instrumentation)
    this._syncTone();
  }

  // ------------------------------------------------------------ marks drawn on the pages
  /** Passages to draw in blue (A) / red (B). */
  marks() {
    const out = [];
    const c = this.active ? this.cur : (this.shown ? this.items.get(this.shown) : null);
    const src = c && (c.a || c.b) ? c : (this.shown ? this.items.get(this.shown) : null);
    if (!src) return out;
    for (const k of ['a', 'b']) if (src[k] && this._here(src[k])) out.push({ ...src[k], tone: k, current: true });
    return out;
  }
  /** Is this side in the document that is open now? (always true today; cross-document later) */
  _here(side) {
    const d = this.docRef();
    return !side.doc || !side.doc.libId || !d || !d.libId || side.doc.libId === d.libId;
  }
  _redraw(...sides) {
    const pages = new Set();
    for (const s of sides) if (s) pages.add(s.page);
    for (const m of this.marks()) pages.add(m.page);
    pages.forEach((p) => this.input.redrawPage(p));
  }
  _syncTone() { if (this.input) this.input.compareTone = this.nextSlot(); }

  get active() { return this.input.mode === 'compare'; }
  nextSlot() { return this.target || (!this.cur.a ? 'a' : (!this.cur.b ? 'b' : 'a')); }

  // ------------------------------------------------------------ mode
  enter() {
    if (this.status === 'done' || this.status === 'error') { /* keep showing the last result until a new one starts */ }
    this.render();
    this._redraw(this.cur.a, this.cur.b);
  }
  onLeave() {
    // leaving the mode: nothing is lost — a finished comparison stays in its card
    const { a, b } = this.cur;
    if (this.status === 'a' || this.status === 'b') { this.cur = { id: null, a: null, b: null }; this.status = 'a'; this.target = null; }
    this.render();
    this._syncTone();
    this._redraw(a, b);
  }

  // ------------------------------------------------------------ selection
  /** A passage was marked while in Compare mode. */
  async onSelection(selection) {
    if (!selection) return;
    const hadBoth = this.cur.a && this.cur.b;
    let slot = this.target;
    if (!slot) {
      if (hadBoth) { this._startNew(false); slot = 'a'; }          // a finished pair: the next mark begins a new comparison
      else slot = !this.cur.a ? 'a' : 'b';
    }
    const other = this.cur[slot === 'a' ? 'b' : 'a'];
    if (other && other.page === selection.page && other.key === selection.key) { this.toast(t('cmpSamePassage')); this.input.redrawPage(selection.page); return; }
    const side = {
      id: selection.id, page: selection.page, gesture: selection.gesture, key: selection.key,
      text: selection.text, reliable: selection.reliable, heading: selection.heading || '',
      rectsN: selection.rectsN, regionN: selection.regionN, strokes: selection.strokes,
      doc: this.docRef(), lines: selection.lines, sel: selection.sel,
    };
    side.section = this.sectionOf(side);
    side.where = this.where(side);
    const prev = this.cur[slot];
    const replacing = !!this.target;
    this.target = null;
    // replacing a side of a running / finished comparison makes it a new comparison (the old card stays)
    if (replacing && (this.status === 'working' || this.status === 'waiting' || this.status === 'done' || this.status === 'error')) {
      this._abortRunning();
      this.cur = { id: null, a: this.cur.a, b: this.cur.b };
    }
    this.cur[slot] = side;
    this.shown = null;
    this._syncTone();
    this._redraw(prev, side);
    if (this.cur.a && this.cur.b) this._run();
    else { this.status = this.cur.a ? 'b' : 'a'; this.render(); }
  }

  _abortRunning() {
    const id = this.cur.id;
    if (!id) return;
    const card = this.panel.cards.get(id);
    if (card && (card.status === 'loading' || card.status === 'streaming')) {
      if (card.req) { card.req.abort(); card.req = null; }
      this.unregisterRequest(id);
      if (this.queued === card) this.queued = null;
      // nothing was answered yet: drop the unfinished card
      if (!card.brief) { this.panel.remove(id); this.items.delete(id); } else this.panel.fail(card, card.part || 'brief', 'cancelled');
    }
  }

  /** Both passages are chosen: create the card and send ONE request. */
  _run() {
    const { a, b } = this.cur;
    if (!a || !b) return;
    const pair = `${a.page}|${a.key}||${b.page}|${b.key}`;
    // the same pair again → show the existing comparison, no new request
    for (const it of this.items.values()) {
      const card = this.panel.cards.get(it.id);
      if (it.pair === pair && card && card.status !== 'error') {
        this.cur = { id: it.id, a: it.a, b: it.b };
        this.status = card.status === 'done' ? 'done' : 'working';
        this.panel.focus(it.id); this.expandPanel(); this.render(); this._redraw(a, b);
        return;
      }
    }
    if (this.cur.id && this.items.has(this.cur.id)) return;      // already started for this pair (duplicate guard)
    const id = this.uid();
    this.cur.id = id;
    const item = { id, a, b, pair };
    this.items.set(id, item);
    const card = this.panel.add({ id, kind: 'compare', page: a.page, gesture: 'area', text: '', a: { where: a.where, text: a.text }, b: { where: b.where, text: b.text } });
    this.expandPanel();
    card.payloadPromise = this._payload(item);
    this.request(card, 'brief');
  }

  async _payload(item) {
    const [a, b] = await Promise.all([this.buildSide(item.a), this.buildSide(item.b)]);
    const d = this.docRef();
    return { docTitle: d ? d.title : '', pageCount: this.pageCount(), a, b };
  }

  /** Send (or re-send) the comparison. One request per call; a running one for the same card is replaced. */
  async request(card, part) {
    if (this.locked()) return;
    if (card.req) { card.req.abort(); card.req = null; this.unregisterRequest(card.id); }
    const mine = this.cur.id === card.id;
    card.part = part;
    if (part === 'detail') {
      card.more.disabled = true; card.detail = '';
      if (card.detailEl) { card.detailEl.remove(); card.detailEl = null; }
    } else { card.brief = ''; card.body.innerHTML = ''; card.body.hidden = true; }
    if (!navigator.onLine) {
      this.panel.setLoading(card, 'waitingNet');
      this.queued = card; card.queuedPart = part;
      if (mine && part === 'brief') { this.status = 'waiting'; this.render(); }
      return;
    }
    this.panel.setLoading(card, part === 'brief' ? 'cmpWorking' : 'thinking');
    if (mine && part === 'brief') { this.status = 'working'; this.render(); }
    const item = this.items.get(card.id);
    if (!card.payloadPromise) card.payloadPromise = this._payload(item);
    let base;
    try { base = await card.payloadPromise; } catch (_) { card.payloadPromise = null; this._failed(card, part, 'internal'); return; }
    if (!this.panel.cards.has(card.id) || card.part !== part) return;
    if (card.req) return;                                        // a request for this card is already in flight
    const payload = { ...base, requestId: this.uid(), mode: part, previousAnswer: part === 'detail' ? card.brief.slice(0, 3500) : '' };
    const t0 = performance.now();
    this.requestCount++;
    const req = this.askStream(payload, {
      onDelta: (txt) => this.panel.appendText(card, part, txt),
      onDone: (meta) => {
        card.req = null; this.unregisterRequest(card.id);
        this.panel.finish(card, part, { ...meta, ms: Math.round(performance.now() - t0) });
        card.saved = { brief: card.brief, detail: card.detail };
        if (this.cur.id === card.id) { this.status = 'done'; this.render(); }
        this.changed(300);                                       // the answer was paid for: keep it
      },
      onError: (err) => {
        card.req = null; this.unregisterRequest(card.id);
        if (err.code === 'unauthorized' || err.code === 'bad_csrf') { this._failed(card, part, 'unauthorized'); this.lockNow(); }
        else if (!navigator.onLine && (err.code === 'net' || err.code === 'stalled')) {
          this.panel.setLoading(card, 'waitingNet'); this.queued = card; card.queuedPart = part;
          if (this.cur.id === card.id && part === 'brief') { this.status = 'waiting'; this.render(); }
        } else this._failed(card, part, err.code);
      },
    }, 'api/compare.php');
    card.req = req;
    this.registerRequest(card.id, req);
  }
  _failed(card, part, code) {
    this.panel.fail(card, part, code);
    if (this.cur.id === card.id && part === 'brief') { this.status = 'error'; this.render(); }
  }
  /** Network is back. */
  flush() {
    const card = this.queued;
    this.queued = null;
    if (card && this.panel.cards.has(card.id)) this.request(card, card.queuedPart || 'brief');
  }
  retry(card) { this.request(card, card.retryPart || 'brief'); }
  cancelCard(card) {
    if (card.req) { card.req.abort(); card.req = null; }
    this.unregisterRequest(card.id);
    if (this.queued === card) this.queued = null;
    this.panel.fail(card, card.part || 'brief', 'cancelled');
    if (this.cur.id === card.id) { this.status = 'error'; this.render(); }
  }
  /** The card was closed: forget the comparison and its marks. */
  remove(id) {
    const it = this.items.get(id);
    const card = this.panel.cards.get(id);
    if (card && card.req) { card.req.abort(); card.req = null; }
    this.unregisterRequest(id);
    if (this.queued && this.queued.id === id) this.queued = null;
    this.items.delete(id);
    this.panel.remove(id);
    if (this.shown === id) this.shown = null;
    if (this.cur.id === id) { this.cur = { id: null, a: null, b: null }; this.status = 'a'; this.target = null; }
    this.render(); this._syncTone();
    if (it) [it.a.page, it.b.page].forEach((p) => this.input.redrawPage(p));
    this.changed();
  }

  /** A request was aborted from outside (lock, erase): reflect it in the bar. */
  sync() {
    const card = this.cur.id ? this.panel.cards.get(this.cur.id) : null;
    if (card) card.req = null;
    if (card && card.status === 'error' && (this.status === 'working' || this.status === 'waiting')) { this.status = 'error'; this.render(); }
  }
  /** Undo: take back the last passage chosen (B, then A). */
  undo() {
    if (this.target) { this.target = null; this._syncTone(); this.render(); return; }
    if (this.status === 'done' || this.status === 'error' || this.status === 'working' || this.status === 'waiting') { this._startNew(); return; }
    const k = this.cur.b ? 'b' : (this.cur.a ? 'a' : null);
    if (!k) return;
    const s = this.cur[k];
    this.cur[k] = null;
    this.status = this.cur.a ? 'b' : 'a';
    this._syncTone(); this.render(); this.input.redrawPage(s.page);
  }

  // ------------------------------------------------------------ controls
  _startNew(render = true) {
    const { a, b } = this.cur;
    this._abortRunning();
    this.cur = { id: null, a: null, b: null };
    this.status = 'a'; this.target = null; this.shown = null;
    this._syncTone();
    if (render) this.render();
    [a, b].forEach((s) => s && this.input.redrawPage(s.page));
  }
  /** Jump to passage A or B of a comparison (bar chip or card chip) and show both marks. */
  showSide(id, k) {
    const it = id && this.items.get(id) ? this.items.get(id) : this.cur;
    const side = it && it[k];
    if (!side || !this._here(side)) return;
    const before = this.marks().map((m) => m.page);
    if (it.id && it !== this.cur) this.shown = it.id;
    else if (it.id && !this.active) this.shown = it.id;
    this.pushBack();
    new Set([...before, it.a && it.a.page, it.b && it.b.page].filter((p) => Number.isInteger(p))).forEach((p) => this.input.redrawPage(p));
    this.viewer.scrollToRect(side.page, side.regionN, 0.22);
    this.input.redrawPage(side.page);
  }
  _onBar(e) {
    const b = e.target.closest('button[data-c]');
    if (!b) return;
    const c = b.dataset.c;
    if (c === 'go-a' || c === 'go-b') { const k = c.slice(-1); if (this.cur[k]) this.showSide(null, k); else { this.target = null; this._syncTone(); } }
    else if (c === 'swap-a' || c === 'swap-b') {
      const k = c.slice(-1);
      this.target = this.target === k ? null : k;
      this._syncTone(); this.render();
    } else if (c === 'reset' || c === 'new') this._startNew();
    else if (c === 'cancel') { this._startNew(false); this.leave(); }
    else if (c === 'retry') { const card = this.panel.cards.get(this.cur.id); if (card) this.retry(card); }
  }

  // ------------------------------------------------------------ bar
  render() {
    const bar = $('cmp-bar');
    const on = this.active;
    bar.hidden = !on;
    if (!on) return;
    const st = this.status;
    const step = st === 'a' ? 0 : st === 'b' ? 1 : st === 'done' ? 3 : 2;
    const msg = this.target ? t('cmpPickReplace', { x: this.target.toUpperCase() })
      : st === 'a' ? t('cmpPickA') : st === 'b' ? t('cmpPickB') : st === 'working' ? t('cmpWorking')
        : st === 'waiting' ? t('waitingNet') : st === 'error' ? t('cmpFailed') : t('cmpDone');
    const chip = (k) => {
      const s = this.cur[k];
      const picking = this.target === k || (!this.target && !s && this.nextSlot() === k && (st === 'a' || st === 'b'));
      return `<span class="cmp-chip cmp-${k}${s ? ' set' : ''}${picking ? ' picking' : ''}">
        <button type="button" class="cmp-go" data-c="go-${k}" ${s ? '' : 'disabled'} aria-label="${esc(t('cmpGoTo', { x: k.toUpperCase() }))}"><span class="cmp-letter">${k.toUpperCase()}</span><span class="cmp-where">${esc(s ? s.where : t(k === 'a' ? 'cmpEmptyA' : 'cmpEmptyB'))}</span></button>
        ${s ? `<button type="button" class="cmp-swap${this.target === k ? ' on' : ''}" data-c="swap-${k}" aria-pressed="${this.target === k}" aria-label="${esc(t('cmpReplace', { x: k.toUpperCase() }))}">${esc(t('cmpReplaceShort'))}</button>` : ''}
      </span>`;
    };
    bar.dataset.state = this.target ? 'replace' : st;
    bar.innerHTML = `
      <div class="cmp-top">
        <ol class="cmp-steps" aria-hidden="true">${[0, 1, 2, 3].map((i) => `<li class="${i < step ? 'ok' : i === step ? 'now' : ''}"></li>`).join('')}</ol>
        <span class="cmp-msg" id="cmp-msg" role="status" aria-live="polite">${st === 'working' ? '<span class="spinner"></span>' : ''}${esc(msg)}</span>
        ${st === 'error' ? `<button type="button" class="cmp-act" data-c="retry">${esc(t('retry'))}</button>` : ''}
        ${st === 'done' || st === 'error' ? `<button type="button" class="cmp-act cmp-new" data-c="new">${esc(t('cmpNew'))}</button>` : (this.cur.a || this.cur.b ? `<button type="button" class="cmp-act" data-c="reset">${esc(t('cmpReset'))}</button>` : '')}
        <button type="button" class="cmp-act cmp-cancel" data-c="cancel" aria-label="${esc(t('cmpCancel'))}">${esc(t('cmpCancel'))}</button>
      </div>
      <div class="cmp-chips">${chip('a')}${chip('b')}</div>`;
  }

  // ------------------------------------------------------------ saving with the document
  /** Finished comparisons (the answer exists), for the encrypted library. */
  serialize() {
    const out = [];
    const side = (s) => ({
      id: s.id, page: s.page, gesture: s.gesture, key: s.key, text: s.text, reliable: s.reliable, heading: s.heading, section: s.section, where: s.where,
      rectsN: s.rectsN, regionN: s.regionN, doc: s.doc || null,
      strokes: s.strokes.map((k) => ({ pts: k.pts.map((q) => ({ nx: r5(q.nx), ny: r5(q.ny) })) })),
    });
    for (const it of this.items.values()) {
      const c = this.panel.cards.get(it.id);
      const brief = c && c.status === 'done' ? c.brief : (c && c.saved ? c.saved.brief : '');
      const detail = c && c.status === 'done' ? c.detail : (c && c.saved ? c.saved.detail : '');
      if (!brief) continue;
      out.push({ id: it.id, a: side(it.a), b: side(it.b), brief, detail });
    }
    return out;
  }
  /** Rebuild saved comparisons: cards and marks come back without any AI request. */
  load(list, okPage) {
    for (const c of Array.isArray(list) ? list : []) {
      if (!c || !c.id || !c.a || !c.b || !c.brief || !okPage(c.a.page) || !okPage(c.b.page)) continue;
      const fix = (s) => ({ ...s, rectsN: s.rectsN || [], strokes: s.strokes || [], lines: [], sel: null, restored: true });
      const item = { id: c.id, a: fix(c.a), b: fix(c.b) };
      item.pair = `${item.a.page}|${item.a.key}||${item.b.page}|${item.b.key}`;
      this.items.set(c.id, item);
      const card = this.panel.add({ id: c.id, kind: 'compare', page: item.a.page, gesture: 'area', text: '', a: { where: item.a.where, text: item.a.text }, b: { where: item.b.where, text: item.b.text } });
      this.panel.restore(card, c.brief, c.detail || '');
      card.saved = { brief: c.brief, detail: c.detail || '' };
    }
  }

  /** Plain text of a comparison (copy / export). */
  textOf(card) {
    const it = this.items.get(card.id);
    if (!it) return '';
    const d = it.a.doc && it.a.doc.title ? it.a.doc.title : '';
    const q = (s) => (s.text ? `«${s.text}»` : t('selectedImage'));
    return [`${t('cmpTitle')}${d ? ' · ' + d : ''}`, '', `A — ${it.a.where}`, q(it.a), '', `B — ${it.b.where}`, q(it.b), '', card.brief, card.detail ? '\n' + card.detail : '']
      .join('\n').replace(/^#{1,6}\s+/gm, '').replace(/\*\*/g, '').trim();
  }

  /** "ទំព័រ ៣" for the where-label when nothing better is known. */
  static pageLabel(page) { return `${t('page')} ${num(page + 1)}`; }
}
