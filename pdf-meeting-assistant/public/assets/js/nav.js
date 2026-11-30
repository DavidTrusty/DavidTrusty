// Search & navigation UI (v1.2): search drawer (local keyword search and
// Claude-powered semantic search), table of contents, session history,
// Back button, document overview and AI reading of scanned pages.
// Local search never uses the network. Anything sent to Claude needs the
// user's explicit authorisation first.

import * as D from './docindex.js';
import { t, num } from './i18n.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const KIND_LABEL = { exact: 'relExact', words: 'relWords', ai: 'relAiTerms', similar: 'relSimilar' };
const AI_LABEL = { high: 'relHigh', medium: 'relMedium', low: 'relLow' };
const errText = (code) => { const k = 'err_' + (code || 'api_error'); const m = t(k); return m === k ? t('err_api_error') : m; };

export class Nav {
  /**
   * @param ctx {viewer, input, indexer, panel, dialog, postJson, askStream, session:()=>object,
   *             locked:()=>bool, showSelection:(id)=>void, registerRequest:(id, req)=>void, unregisterRequest:(id)=>void, docTitle:()=>string}
   */
  constructor(ctx) {
    Object.assign(this, ctx);
    this.mode = 'local';
    this.tab = 'results';
    this.history = [];
    this.bookmarks = [];       // [{page, label, at}]
    this.backStack = [];
    this.lastResults = null;
    this.consent = { search: false };
    this.busy = null;          // running AI job {cancel}
    this.typeTimer = 0;
    this.expanded = new Set();

    $('btn-search').addEventListener('click', () => this.toggle());
    $('nav-close').addEventListener('click', () => this.close());
    $('search-form').addEventListener('submit', (e) => { e.preventDefault(); clearTimeout(this.typeTimer); this.runSearch($('search-input').value); });
    $('search-input').addEventListener('input', () => {
      if (this.mode !== 'local') return;
      clearTimeout(this.typeTimer);
      const q = $('search-input').value;
      this.typeTimer = setTimeout(() => {
        // live results while typing; never replace results the user is already using for the same query
        if (q.trim().length >= 2 && !(this.lastResults && this.lastResults.query === q.trim())) this.runSearch(q, { quiet: true });
      }, 280);
    });
    $('search-mode').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-v]');
      if (!b) return;
      this.setMode(b.dataset.v);
    });
    $('nav-tabs').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-tab]');
      if (b) this.setTab(b.dataset.tab);
    });
    $('back-pill').addEventListener('click', () => this.back());
    $('btn-overview').addEventListener('click', () => this.overview());
    $('nav-results').addEventListener('click', (e) => this._onResultClick(e));
    $('nav-toc').addEventListener('click', (e) => this._onTocClick(e));
    $('nav-history').addEventListener('click', (e) => this._onHistoryClick(e));
    $('index-status').addEventListener('click', (e) => { if (e.target.closest('#btn-transcribe')) this.transcribe(); });
    this.indexer.addEventListener('progress', () => this.updateStatus());
    this.indexer.addEventListener('complete', () => { if (this.tab === 'toc') this.renderToc(); });
    this.setMode('local');
    this.updateStatus();
  }

  // ------------------------------------------------------------ drawer
  get isOpen() { return !$('nav').hidden; }
  open(tab) {
    $('nav').hidden = false;
    $('btn-search').setAttribute('aria-expanded', 'true');
    if (tab) this.setTab(tab);
    if (this.tab === 'toc') this.renderToc();
    if (this.tab === 'history') this.renderHistory();
    this.updateStatus();
    if (this.tab === 'results') setTimeout(() => $('search-input').focus({ preventScroll: true }), 60);
  }
  close() { $('nav').hidden = true; $('btn-search').setAttribute('aria-expanded', 'false'); $('search-input').blur(); }
  toggle() { this.isOpen ? this.close() : this.open(); }

  setMode(m) {
    this.mode = m;
    $('search-mode').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === m));
    $('search-mode-note').textContent = m === 'ai' ? t('modeAiNote') : t('modeLocalNote');
    $('search-input').placeholder = m === 'ai' ? t('searchPlaceholderAi') : t('searchPlaceholder');
  }

  setTab(tab) {
    this.tab = tab;
    $('nav-tabs').querySelectorAll('button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === tab)));
    $('nav-results').hidden = tab !== 'results';
    $('nav-toc').hidden = tab !== 'toc';
    $('nav-history').hidden = tab !== 'history';
    $('search-form').hidden = tab !== 'results';
    $('search-mode-wrap').hidden = tab !== 'results';
    if (tab === 'toc') this.renderToc();
    if (tab === 'history') this.renderHistory();
  }

  // ------------------------------------------------------------ document lifecycle
  onDocument() {
    this.reset();
    this.indexer.start();
  }

  reset() {
    if (this.busy) this.busy.cancel();
    this.busy = null;
    this.indexer.reset();
    this.history = [];
    this.bookmarks = [];
    this.backStack = [];
    this.lastResults = null;
    this.consent = { search: false };
    this.expanded.clear();
    this.input.searchHighlight = null;
    $('search-input').value = '';
    $('nav-results').innerHTML = '';
    $('nav-toc').innerHTML = '';
    $('nav-history').innerHTML = '';
    this.updateBack();
    this.updateStatus();
    this.close();
  }

  clearHighlight() {
    const sh = this.input.searchHighlight;
    this.input.searchHighlight = null;
    if (sh) this.input.redrawPage(sh.page);
  }

  // ------------------------------------------------------------ status / progress
  updateStatus() {
    const ix = this.indexer;
    const total = ix.total, done = ix.done;
    const bar = $('index-bar');
    const pct = total ? Math.round((done / total) * 100) : 0;
    bar.hidden = !total || ix.complete;
    bar.firstElementChild.style.width = pct + '%';
    const st = $('index-status');
    if (!total) { st.innerHTML = ''; $('btn-overview').disabled = true; return; }
    const toc = ix.toc();
    const arts = toc.filter((e) => e.level === 4).length;
    const chaps = toc.filter((e) => e.level <= 1 && e.kind === 'structured').length;
    let html = ix.complete
      ? `<span class="ok-dot"></span>${esc(t('indexReady', { p: num(total), c: num(chaps), a: num(arts) }))}`
      : `<span class="spinner sm"></span>${esc(t('indexing', { d: num(done), p: num(total) }))}`;
    const bad = ix.unreadablePages();
    if (bad.length) {
      html += `<div class="idx-warn">${esc(t('unreadablePages', { n: num(bad.length), pages: D.pageRanges(bad.map((i) => i + 1)) }))}
        <button type="button" class="link-btn" id="btn-transcribe">${esc(t('readWithAi'))}</button></div>`;
    }
    if (this.busy && this.busy.label) html += `<div class="idx-job"><span class="spinner sm"></span>${esc(this.busy.label)}</div>`;
    st.innerHTML = html;
    $('btn-overview').disabled = !!this.busy || ix.idx.paras.size === 0;
  }

  // ------------------------------------------------------------ search
  async runSearch(query, { quiet = false } = {}) {
    query = (query || '').trim();
    if (!query || !this.viewer.pageCount) return;
    this.clearHighlight();
    if (this.mode === 'ai') return this.aiSearch(query);
    const t0 = performance.now();
    const res = this.indexer.search(query, { limit: 40 });
    const ms = Math.round(performance.now() - t0);
    const results = res.map((r) => ({ ...r, aiRel: null, why: '' }));
    this.lastResults = { query, mode: 'local', results, answer: '', ms };
    this.renderResults();
    if (!quiet || results.length) this._addHistory({ kind: 'search', query, mode: 'local', count: results.length, snapshot: this.lastResults });
  }

  async aiSearch(query) {
    if (this.locked()) return;
    if (!navigator.onLine) { this._resultsMessage(t('aiNeedsInternet')); return; }
    if (!this.consent.search) {
      const r = await this.dialog({ title: t('aiSearchConsentTitle'), html: t('aiSearchConsentBody'), ok: t('allowForDoc'), cancel: t('cancel') });
      if (!r.ok) return;
      this.consent.search = true;
    }
    if (this.busy) this.busy.cancel();
    let cancelled = false;
    const job = { cancel: () => { cancelled = true; }, label: t('aiSearching') };
    this.busy = job;
    this.updateStatus();
    this._resultsMessage(t('aiSearching'), true);
    const t0 = performance.now();
    try {
      let terms = [], intent = '';
      try {
        const ex = await this.postJson('api/search-expand.php', { query });
        terms = ex.terms || []; intent = ex.intent || '';
      } catch (err) {
        if (err.status === 401 || err.status === 403) throw err;
        terms = []; // fall back to local search
      }
      if (cancelled) return;
      const local = this.indexer.search(query, { terms: [query, ...terms], limit: 40 });
      const cands = local.slice(0, 12);
      let ranked = null, answer = '';
      if (cands.length) {
        const payload = {
          query,
          candidates: cands.map((r) => ({ id: r.para.id, label: this._locLabel(r.para), text: r.para.text.slice(0, 1150) })),
        };
        try {
          const rr = await this.postJson('api/search-rank.php', payload);
          ranked = new Map((rr.results || []).map((x) => [x.id, x]));
          answer = rr.answer || '';
        } catch (err) {
          if (err.status === 401 || err.status === 403) throw err;
        }
      }
      if (cancelled) return;
      const order = { high: 0, medium: 1, low: 2 };
      let results = local.map((r) => {
        const x = ranked ? ranked.get(r.para.id) : null;
        return { ...r, aiRel: x ? x.relevance : null, why: x ? x.why : '' };
      });
      if (ranked) {
        // keep ranked passages that are relevant, plus unranked ones beyond the 12 that were sent
        results = results.filter((r, i) => (r.aiRel ? r.aiRel !== 'none' : i >= cands.length));
        results.sort((a, b) => (order[a.aiRel] ?? 3) - (order[b.aiRel] ?? 3) || b.score - a.score);
      }
      this.lastResults = { query, mode: 'ai', results, answer, intent, terms, ms: Math.round(performance.now() - t0), degraded: !ranked && cands.length > 0, noTerms: !terms.length };
      this.renderResults();
      this._addHistory({ kind: 'search', query, mode: 'ai', count: results.length, snapshot: this.lastResults });
    } catch (err) {
      if (!cancelled) this._resultsMessage(errText(err.code));
    } finally {
      if (this.busy === job) this.busy = null;
      this.updateStatus();
    }
  }

  _locLabel(p) {
    const parts = [`${t('page')} ${p.page + 1}`];
    if (p.article) parts.push(p.article);
    else if (p.section) parts.push(p.section.slice(0, 40));
    else if (p.chapter) parts.push(p.chapter.slice(0, 40));
    return parts.join(' · ');
  }

  _resultsMessage(msg, spinner = false) {
    $('nav-results').innerHTML = `<p class="nav-msg">${spinner ? '<span class="spinner sm"></span>' : ''}${esc(msg)}</p>`;
  }

  renderResults() {
    const lr = this.lastResults;
    const box = $('nav-results');
    if (!lr) { box.innerHTML = ''; return; }
    const ix = this.indexer;
    let head = '';
    const scope = ix.complete ? '' : ' ' + t('partialIndex', { d: num(ix.done), p: num(ix.total) });
    const n = num(lr.results.length) + (lr.results.length >= 40 ? '+' : '');
    head += `<p class="nav-sum">${esc(t(lr.mode === 'ai' ? 'resultsAi' : 'resultsLocal', { n }))}${esc(scope)}</p>`;
    if (lr.mode === 'ai') {
      if (lr.answer) {
        const ans = esc(lr.answer).replace(/\[(\d+)\]/g, (m, id) => {
          const i = lr.results.findIndex((r) => r.para.id === +id);
          return i >= 0 ? `<button type="button" class="cite" data-i="${i}">${esc(t('page'))} ${num(lr.results[i].para.page + 1)}</button>` : '';
        });
        head += `<div class="ai-answer"><div class="ai-tag">${esc(t('aiAnswerTag'))}</div><p>${ans}</p></div>`;
      }
      if (lr.degraded) head += `<p class="nav-note">${esc(t('aiRankFailed'))}</p>`;
      if (lr.noTerms) head += `<p class="nav-note">${esc(t('aiExpandFailed'))}</p>`;
      if (lr.intent) head += `<p class="nav-note">${esc(t('aiLookingFor'))} ${esc(lr.intent)}</p>`;
    }
    if (!lr.results.length) {
      const bad = ix.unreadablePages().length;
      box.innerHTML = head + `<p class="nav-msg">${esc(t('noResults'))}${bad ? '<br>' + esc(t('noResultsUnreadable', { n: num(bad) })) : ''}</p>`;
      return;
    }
    box.innerHTML = head + lr.results.map((r, i) => {
      const sn = D.snippet(r.para, r.matches);
      let text = '', last = 0;
      for (const [a, b] of sn.marks) { text += esc(sn.text.slice(last, a)) + '<mark>' + esc(sn.text.slice(a, b)) + '</mark>'; last = b; }
      text += esc(sn.text.slice(last));
      const rel = r.aiRel ? `<span class="rel rel-${r.aiRel}">${esc(t(AI_LABEL[r.aiRel]))}</span>` : `<span class="rel rel-${r.kind}">${esc(t(KIND_LABEL[r.kind]))}</span>`;
      const src = r.para.source === 'ai' ? `<span class="rel rel-src">${esc(t('fromAiReading'))}</span>` : '';
      return `<button type="button" class="res" data-i="${i}">
        <span class="res-top"><b>${esc(t('page'))} ${num(r.para.page + 1)}</b>${r.para.article ? ' · ' + esc(r.para.article) : ''}${rel}${src}</span>
        <span class="res-snip">${text}</span>${r.why ? `<span class="res-why">${esc(r.why)}</span>` : ''}</button>`;
    }).join('');
  }

  _onResultClick(e) {
    clearTimeout(this.typeTimer);
    const b = e.target.closest('[data-i]');
    if (!b || !this.lastResults) return;
    const r = this.lastResults.results[+b.dataset.i];
    if (!r) return;
    this.goToPara(r.para, r.matches);
    this._addHistory({ kind: 'passage', page: r.para.page, label: this._locLabel(r.para), snippet: D.snippet(r.para, r.matches, 40).text, paraId: r.para.id, matches: r.matches, source: 'search' });
  }

  // ------------------------------------------------------------ navigation
  pushBack() {
    const pos = this.viewer.getPosition();
    if (pos) { this.backStack.push(pos); if (this.backStack.length > 30) this.backStack.shift(); }
    this.updateBack();
  }

  back() {
    const pos = this.backStack.pop();
    if (pos) this.viewer.setPosition(pos);
    this.updateBack();
  }

  updateBack() {
    const pill = $('back-pill');
    const top = this.backStack[this.backStack.length - 1];
    pill.hidden = !top;
    if (top) pill.querySelector('span').textContent = t('backTo', { p: num(top.index + 1) });
  }

  /** Jump to a paragraph, highlight the match (or the whole paragraph). */
  goToPara(p, matches) {
    const page = this.viewer.pages[p.page];
    if (!page) return;
    this.pushBack();
    const W = page.wPts, H = page.hPts;
    const rects = D.matchRects(p, matches).map((r) => ({ x0: r.x0 / W, y0: r.y0 / H, x1: r.x1 / W, y1: r.y1 / H }));
    const prev = this.input.searchHighlight;
    this.input.searchHighlight = { page: p.page, rectsN: rects };
    if (prev && prev.page !== p.page) this.input.redrawPage(prev.page);
    const box = rects.reduce((a, r) => ({ x0: Math.min(a.x0, r.x0), y0: Math.min(a.y0, r.y0), x1: Math.max(a.x1, r.x1), y1: Math.max(a.y1, r.y1) }), { x0: 1, y0: 1, x1: 0, y1: 0 });
    if (this.isNarrow() || this.isOpen) this.close();
    requestAnimationFrame(() => {
      this.viewer.scrollToRect(p.page, box);
      this.input.redrawPage(p.page);
    });
  }

  isNarrow() { return window.innerWidth < 900; }

  // ------------------------------------------------------------ table of contents
  // ------------------------------------------------------------ bookmarks (v1.5)
  _bookmarksHtml() {
    const cur = this.viewer.currentPage;
    const has = this.bookmarks.some((b) => b.page === cur);
    const rows = this.bookmarks.slice().sort((a, b) => a.page - b.page).map((b) => `<div class="bm-row"><button type="button" class="toc-row bm" data-bm="${b.page}"><span class="toc-label"><b>🔖 ${esc(t('page'))} ${num(b.page + 1)}</b> ${esc(b.label || '')}</span></button><button type="button" class="bm-del" data-bmdel="${b.page}" aria-label="${esc(t('remove'))}">✕</button></div>`).join('');
    return `<div class="bm-box"><button type="button" class="bm-add" id="btn-bookmark" ${this.viewer.pageCount ? '' : 'disabled'}>🔖 ${esc(t(has ? 'bookmarkRemove' : 'bookmarkAdd', { p: num(cur + 1) }))}</button>${rows}</div>`;
  }
  toggleBookmark(page = this.viewer.currentPage) {
    const i = this.bookmarks.findIndex((b) => b.page === page);
    if (i >= 0) this.bookmarks.splice(i, 1);
    else {
      // label: the nearest outline entry at or before this page
      const e = this.indexer.toc().filter((x) => x.page <= page).pop();
      this.bookmarks.push({ page, label: e ? `${e.label || ''} ${e.title || ''}`.trim().slice(0, 60) : '', at: Date.now() });
    }
    if (this.changed) this.changed();
    if (this.tab === 'toc') this.renderToc();
  }

  /** History in a form that can be saved with the document (search results themselves are not kept). */
  serializeHistory() {
    return this.history.slice(-60).map((h) => (h.kind === 'search'
      ? { kind: 'search', query: h.query, mode: h.mode, count: h.count, time: h.time }
      : { kind: 'passage', page: h.page, label: h.label, snippet: h.snippet, paraId: h.paraId, selId: h.selId, source: h.source, time: h.time }));
  }
  loadState({ history, bookmarks, consent } = {}) {
    this.history = Array.isArray(history) ? history.filter((h) => h && h.kind) : [];
    this.bookmarks = Array.isArray(bookmarks) ? bookmarks.filter((b) => b && Number.isInteger(b.page)) : [];
    if (consent && typeof consent === 'object') this.consent = { search: !!consent.search };
  }

  renderToc() {
    const box = $('nav-toc');
    const toc = this.indexer.toc();
    if (!toc.length) {
      box.innerHTML = this._bookmarksHtml() + `<p class="nav-msg">${esc(this.indexer.complete ? t('tocEmpty') : t('tocBuilding'))}</p>`;
      return;
    }
    // Group by top-level entries (book / chapter); others nest under the last group.
    const groups = [];
    let cur = null;
    toc.forEach((e, i) => {
      if (e.level <= 1 || !cur) { cur = { head: e, i, items: [] }; groups.push(cur); if (e.level > 1) { cur.items.push({ e, i }); cur.head = null; } }
      else cur.items.push({ e, i });
    });
    const row = (e, i, extra = '') => `<button type="button" class="toc-row lv${e.level}${extra}" data-t="${i}">
      <span class="toc-label">${e.label ? `<b>${esc(e.label)}</b> ` : ''}${esc(e.title || '')}</span><span class="toc-page">${num(e.page + 1)}</span></button>`;
    const autoOpen = toc.length <= 60;
    box.innerHTML = this._bookmarksHtml() + `<p class="nav-note">${esc(t('tocNote'))}${this.indexer.complete ? '' : ' ' + esc(t('partialIndex', { d: num(this.indexer.done), p: num(this.indexer.total) }))}</p>` + groups.map((g, gi) => {
      const open = autoOpen || this.expanded.has(gi);
      const head = g.head ? `<div class="toc-group">${g.items.length ? `<button type="button" class="toc-tw" data-g="${gi}" aria-expanded="${open}">›</button>` : '<span class="toc-tw-sp"></span>'}${row(g.head, g.i)}</div>` : '';
      const kids = (open || !g.head) ? `<div class="toc-kids">${g.items.map(({ e, i }) => row(e, i)).join('')}</div>` : '';
      return head + kids;
    }).join('');
  }

  _onTocClick(e) {
    if (e.target.closest('#btn-bookmark')) { this.toggleBookmark(); return; }
    const del = e.target.closest('[data-bmdel]');
    if (del) { this.toggleBookmark(+del.dataset.bmdel); return; }
    const bm = e.target.closest('[data-bm]');
    if (bm) { this.pushBack(); this.viewer.goToPage(+bm.dataset.bm); if (this.isNarrow()) this.close(); return; }
    const tw = e.target.closest('[data-g]');
    if (tw) { const g = +tw.dataset.g; this.expanded.has(g) ? this.expanded.delete(g) : this.expanded.add(g); this.renderToc(); return; }
    const b = e.target.closest('[data-t]');
    if (!b) return;
    const entry = this.indexer.toc()[+b.dataset.t];
    if (!entry) return;
    const p = this.indexer.idx.paras.get(entry.paraId);
    if (!p) return;
    // Highlight the heading line(s) only.
    const lines = p.lines.filter((l) => l.y0 >= entry.y0 - 1 && l.y1 <= entry.y1 + 1).slice(0, 2);
    const one = { ...p, lines: lines.length ? lines : p.lines.slice(0, 1) };
    this.goToPara(one, []);
    this._addHistory({ kind: 'passage', page: entry.page, label: `${t('page')} ${entry.page + 1} · ${entry.label || entry.title}`, snippet: entry.title, paraId: p.id, matches: [], source: 'toc' });
  }

  // ------------------------------------------------------------ history
  _addHistory(h) {
    h.time = Date.now();
    const last = this.history[this.history.length - 1];
    if (last && last.kind === h.kind && last.query === h.query && last.mode === h.mode && h.kind === 'search') { this.history[this.history.length - 1] = h; }
    else if (last && h.kind === 'passage' && last.kind === 'passage' && last.paraId === h.paraId && last.selId === h.selId) { last.time = h.time; }
    else this.history.push(h);
    if (this.history.length > 100) this.history.shift();
    if (this.changed) this.changed();
    if (this.tab === 'history' && this.isOpen) this.renderHistory();
  }

  /** Called when an AI-pen selection is made, so it appears in the session history. */
  addPenPassage(sel) {
    this._addHistory({ kind: 'passage', page: sel.page, label: `${t('page')} ${sel.page + 1}${sel.heading ? ' · ' + sel.heading : ''}`, snippet: (sel.text || t('selectedImage')).slice(0, 90), selId: sel.id, source: 'pen' });
  }

  renderHistory() {
    const box = $('nav-history');
    if (!this.history.length) { box.innerHTML = `<p class="nav-msg">${esc(t('historyEmpty'))}</p>`; return; }
    box.innerHTML = `<p class="nav-note">${esc(t('historyNote'))}</p>` + this.history.map((h, i) => ({ h, i })).reverse().map(({ h, i }) => {
      const time = new Date(h.time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      if (h.kind === 'search') {
        return `<button type="button" class="hist" data-h="${i}"><span class="hist-ico">⌕</span><span class="hist-main"><b>${esc(h.query)}</b>
          <small>${esc(h.mode === 'ai' ? t('modeAiShort') : t('modeLocalShort'))} · ${esc(t('nResults', { n: num(h.count) }))} · ${esc(time)}</small></span></button>`;
      }
      const ico = h.source === 'pen' ? '✎' : (h.source === 'toc' ? '☰' : '➜');
      return `<button type="button" class="hist" data-h="${i}"><span class="hist-ico">${ico}</span><span class="hist-main"><b>${esc(h.label)}</b><small>${esc(h.snippet || '')} · ${esc(time)}</small></span></button>`;
    }).join('');
  }

  _onHistoryClick(e) {
    const b = e.target.closest('[data-h]');
    if (!b) return;
    const h = this.history[+b.dataset.h];
    if (!h) return;
    if (h.kind === 'search' && !h.snapshot) {
      // Restored from the library: results are not stored. Local searches run again
      // (free, on the device); AI searches wait for the user to press Search.
      this.setMode(h.mode === 'ai' ? 'ai' : 'local');
      $('search-input').value = h.query;
      this.setTab('results');
      if (h.mode !== 'ai') this.runSearch(h.query, { quiet: true });
      return;
    }
    if (h.kind === 'search') {
      // Show the saved results again (no new AI call).
      this.lastResults = h.snapshot;
      this.setMode(h.mode);
      $('search-input').value = h.query;
      this.setTab('results');
      this.renderResults();
      return;
    }
    if (h.selId) { if (this.isNarrow()) this.close(); this.pushBack(); this.showSelection(h.selId); return; }
    const p = this.indexer.idx.paras.get(h.paraId);
    if (p) this.goToPara(p, h.matches || []);
    else if (Number.isInteger(h.page)) { this.pushBack(); this.viewer.goToPage(h.page); if (this.isNarrow()) this.close(); }
  }

  // ------------------------------------------------------------ AI: document overview
  async overview() {
    if (this.locked()) return;
    if (!navigator.onLine) { await this.dialog({ title: t('docOverview'), html: `<p>${esc(t('aiNeedsInternet'))}</p>`, cancel: null }); return; }
    const ix = this.indexer;
    const { text, truncated } = D.overviewOutline(ix.idx, 24000);
    if (!text.trim()) { await this.dialog({ title: t('docOverview'), html: `<p>${esc(t('overviewNoText'))}</p>`, cancel: null }); return; }
    const analysed = ix.idx.pages.filter((e) => e && (e.status === 'ok' || e.status === 'ai')).length;
    const bad = ix.unreadablePages();
    const usd = this._estimate(text.length, 2500);
    const parts = [`<p>${esc(t('overviewConsent', { a: num(analysed), p: num(ix.total) }))}</p>`];
    if (!ix.complete) parts.push(`<p class="warn">${esc(t('overviewPartial', { d: num(ix.done), p: num(ix.total) }))}</p>`);
    if (bad.length) parts.push(`<p class="warn">${esc(t('overviewSkipped', { pages: D.pageRanges(bad.map((i) => i + 1)) }))}</p>`);
    parts.push(`<p class="muted">${esc(t('costEstimate', { usd }))}</p>`);
    const r = await this.dialog({ title: t('docOverview'), html: parts.join(''), ok: t('sendToClaude'), cancel: t('cancel') });
    if (!r.ok) return;
    const id = 'ov-' + Date.now();
    const card = this.panel.add({ id, kind: 'overview', page: -1, gesture: 'area', text: t('overviewBasis', { a: num(analysed), p: num(ix.total) }) });
    this.expandPanel();
    const payload = {
      title: this.docTitle(), pageCount: ix.total, analysedPages: analysed,
      skippedNote: bad.length ? `${D.pageRanges(bad.map((i) => i + 1))} (scanned or unreadable text)` + (ix.complete ? '' : `; pages ${ix.done + 1}–${ix.total} not yet indexed`) : (ix.complete ? '' : `pages ${ix.done + 1}–${ix.total} not yet indexed`),
      truncated, outline: text,
    };
    card.part = 'detail';
    const req = this.askStream(payload, {
      onDelta: (s) => this.panel.appendText(card, 'brief', s),
      onDone: (m) => { this.unregisterRequest(id); this.panel.finish(card, 'detail', m); if (this.changed) this.changed(); },
      onError: (err) => { this.unregisterRequest(id); this.panel.fail(card, 'detail', err.code); },
    }, 'api/overview.php');
    this.registerRequest(id, req);
    if (this.isNarrow()) this.close();
  }

  _estimate(chars, outTokens) {
    const s = this.session() || {};
    const p = s.aiPricing || { input: 4, output: 20 };
    const usd = ((chars + 3000) * p.input + outTokens * p.output) / 1e6;
    return usd < 0.01 ? '< 0.01' : usd.toFixed(2);
  }

  // ------------------------------------------------------------ AI: read scanned / unreadable pages
  async transcribe() {
    if (this.locked() || this.busy) return;
    const pages = this.indexer.unreadablePages();
    if (!pages.length) return;
    if (!navigator.onLine) { await this.dialog({ title: t('readWithAi'), html: `<p>${esc(t('aiNeedsInternet'))}</p>`, cancel: null }); return; }
    const s = this.session() || {};
    const p = s.aiPricing || { input: 4, output: 20 };
    const per = (1600 * p.input + 2500 * p.output) / 1e6;
    const r = await this.dialog({
      title: t('readWithAi'),
      html: `<p>${esc(t('transcribeConsent', { n: num(pages.length), pages: D.pageRanges(pages.map((i) => i + 1)) }))}</p><p class="muted">${esc(t('costEstimate', { usd: (per * pages.length).toFixed(2) }))} (${esc(t('perPage', { usd: per.toFixed(3) }))})</p>`,
      ok: t('sendToClaude'), cancel: t('cancel'),
    });
    if (!r.ok) return;
    let cancelled = false;
    const job = { cancel: () => { cancelled = true; }, label: '' };
    this.busy = job;
    let ok = 0, failed = null;
    for (let k = 0; k < pages.length && !cancelled; k++) {
      job.label = t('transcribing', { d: num(k + 1), n: num(pages.length) });
      this.updateStatus();
      try {
        const image = await this.viewer.renderRegion(pages[k], { x0: 0, y0: 0, x1: 1, y1: 1 }, { maxSide: 1600, minWidth: 0, targetPtScale: 2, quality: 0.82 });
        if (cancelled) break;
        const res = await this.postJson('api/transcribe.php', { page: pages[k] + 1, image });
        if (res.readable && res.paragraphs && res.paragraphs.length) { this.indexer.addTranscription(pages[k], res.paragraphs); ok++; }
      } catch (err) {
        failed = err.code || 'net';
        break;
      }
    }
    this.busy = null;
    if (ok && this.changed) this.changed();
    this.updateStatus();
    const msg = t('transcribeDone', { n: num(ok), p: num(pages.length) }) + (failed ? ' ' + errText(failed) : '');
    this._resultsMessage(msg);
    if (this.lastResults && $('search-input').value.trim()) this.runSearch($('search-input').value, { quiet: true });
  }
}
