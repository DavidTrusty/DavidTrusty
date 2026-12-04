// Search & navigation UI (v1.2): search drawer (local keyword search and
// Claude-powered semantic search), table of contents, session history,
// Back button, document overview and AI reading of scanned pages.
// Local search never uses the network. Anything sent to Claude needs the
// user's explicit authorisation first.

import * as D from './docindex.js';
import { treeOf, entryAt } from './outline.js';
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
    this.tocEdits = {};        // user corrections of the outline: id -> {title?, hidden?, level?}
    this.tocOpen = new Set(); this.tocEdit = false; this.tocQuery = ''; this.pdfOutline = null; this._tocInit = false;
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
    let tocTick = 0;
    const onMove = () => { if (tocTick) return; tocTick = setTimeout(() => { tocTick = 0; this.updateTocCurrent(); }, 150); };
    this.viewer.addEventListener('pagechange', onMove);
    this.viewer.viewerEl.addEventListener('scroll', onMove, { passive: true });
    this.setMode('local');
    this.updateStatus();
  }

  // ------------------------------------------------------------ drawer
  get isOpen() { return !$('nav').hidden; }
  open(tab) {
    $('nav').hidden = false;
    document.body.classList.add('nav-open');
    $('btn-search').setAttribute('aria-expanded', 'true');
    if (tab) this.setTab(tab);
    if (this.tab === 'toc') this.renderToc();
    if (this.tab === 'history') this.renderHistory();
    this.updateStatus();
    if (this.tab === 'results') setTimeout(() => $('search-input').focus({ preventScroll: true }), 60);
  }
  close() { $('nav').hidden = true; document.body.classList.remove('nav-open'); $('btn-search').setAttribute('aria-expanded', 'false'); $('search-input').blur(); }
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
    this.loadPdfOutline();
  }

  reset() {
    if (this.busy) this.busy.cancel();
    this.busy = null;
    this.indexer.reset();
    this.history = [];
    this.bookmarks = [];
    this.tocEdits = {}; this.tocOpen = new Set(); this.tocEdit = false; this.tocQuery = ''; this.pdfOutline = null; this._tocInit = false; this._toc = null;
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
    const heads = this.tocEntries().filter((e) => !e.docTitle).length;
    let html = ix.complete
      ? `<span class="ok-dot"></span>${esc(t('indexReady', { p: num(total), h: num(heads) }))}`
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
      const e = this.tocEntries().filter((x) => x.page <= page && !x.docTitle).pop();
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
  loadState({ history, bookmarks, consent, tocEdits } = {}) {
    this.tocEdits = tocEdits && typeof tocEdits === 'object' ? tocEdits : {};
    this.history = Array.isArray(history) ? history.filter((h) => h && h.kind) : [];
    this.bookmarks = Array.isArray(bookmarks) ? bookmarks.filter((b) => b && Number.isInteger(b.page)) : [];
    if (consent && typeof consent === 'object') this.consent = { search: !!consent.search, chat: !!consent.chat };
  }

  // ------------------------------------------------------------ outline (v1.6)
  /** The outline shown to the user: embedded PDF bookmarks when the file has them, else the detected headings; with the user's corrections. */
  tocEntries(includeHidden = false) {
    const base = this.pdfOutline && this.pdfOutline.length >= 3 ? this.pdfOutline : this.indexer.toc();
    const out = [];
    for (const e of base) {
      const ed = this.tocEdits[e.id];
      if (ed && ed.hidden && !includeHidden) continue;
      out.push(ed ? { ...e, title: ed.title !== undefined ? ed.title : e.title, label: ed.title !== undefined ? '' : e.label, level: ed.level !== undefined ? ed.level : e.level, edited: true, hidden: !!ed.hidden } : e);
    }
    return out;
  }
  /** The heading a position belongs to (for labels such as "ទំព័រ ៣ · ២.១. តួនាទី និងភារកិច្ច"). */
  sectionLabel(page, yPts) {
    const list = this.tocEntries().filter((x) => !x.docTitle);
    const e = entryAt(list, page, yPts);
    if (!e) return '';
    const name = (x) => `${x.label} ${x.leaf ? '' : x.title}`.trim();
    if (!e.leaf) return name(e).slice(0, 60);
    // an article: "ផ្នែកទី ១ … · មាត្រា ៣" (the section it belongs to, then the article number)
    let parent = null;
    for (let k = list.indexOf(e) - 1; k >= 0; k--) if (!list[k].leaf && list[k].level < e.level) { parent = list[k]; break; }
    return (parent ? name(parent).slice(0, 44) + ' · ' : '') + e.label;
  }

  renderToc() {
    const box = $('nav-toc');
    const keepScroll = box.scrollTop;
    const all = this.tocEntries(this.tocEdit);
    const title = all.find((e) => e.docTitle);
    const toc = all.filter((e) => !e.docTitle);
    this._toc = toc;
    if (!toc.length) {
      const bad = this.indexer.unreadablePages().length, total = this.indexer.total || 0;
      const msg = !this.indexer.complete ? t('tocBuilding') : (total && bad >= total * 0.6 ? t('tocScanned') : t('tocEmpty'));
      const scanned = this.indexer.complete && total && bad >= total * 0.6;
      box.innerHTML = this._bookmarksHtml() + `<p class="nav-msg">${esc(msg)}</p>` + (scanned ? `<p class="nav-msg"><button type="button" class="btn-primary" id="toc-transcribe">${esc(t('readWithAi'))}</button></p>` : '');
      return;
    }
    const parents = treeOf(toc);
    const hasKids = new Set(parents.filter((p) => p >= 0));
    // default: everything open for short outlines; for long ones only the upper levels (articles folded away)
    if (!this._tocInit) {
      this._tocInit = true;
      const small = toc.length <= 45;
      const minLevel = Math.min(...toc.map((e) => e.level));
      toc.forEach((e, i) => { if (hasKids.has(i) && (small || (e.level === minLevel && toc.filter((x) => x.level === minLevel).length <= 12 && !toc.some((x, k) => parents[k] === i && x.leaf)))) this.tocOpen.add(e.id); });
    }
    const q = D.norm(this.tocQuery || '').trim();
    let show = null;
    if (q) {
      show = new Set();
      toc.forEach((e, i) => { if (D.norm(`${e.label} ${e.title}`).includes(q)) { for (let k = i; k >= 0; k = parents[k]) show.add(k); } });
    }
    const cur = this._currentTocIndex(toc);
    const depth = (i) => { let d = 0; for (let k = parents[i]; k >= 0; k = parents[k]) d++; return d; };
    const visible = (i) => { if (show) return show.has(i); for (let k = parents[i]; k >= 0; k = parents[k]) if (!this.tocOpen.has(toc[k].id)) return false; return true; };
    const rows = [];
    toc.forEach((e, i) => {
      if (!visible(i)) return;
      const d = Math.min(5, depth(i));
      const open = show ? true : this.tocOpen.has(e.id);
      const tw = hasKids.has(i) ? `<button type="button" class="toc-tw" data-g="${i}" aria-expanded="${open}" aria-label="${esc(t(open ? 'tocCollapse' : 'tocExpand'))}">›</button>` : '<span class="toc-tw-sp"></span>';
      const badge = e.source === 'ai' ? `<span class="toc-ai">${esc(t('readByAiShort'))}</span>` : '';
      const edit = this.tocEdit ? `<button type="button" class="toc-edit" data-e="${i}" aria-label="${esc(t('tocEditRow'))}">✎</button>` : '';
      rows.push(`<div class="toc-item d${d}${i === cur ? ' cur' : ''}${e.hidden ? ' hid' : ''}${d === 0 ? ' top' : ''}${e.leaf ? ' leaf' : ''}" data-i="${i}">${tw}<button type="button" class="toc-row" data-t="${i}">
        <span class="toc-label">${e.label ? `<b>${esc(e.label)}</b> ` : ''}${esc(e.title || '')}${badge}</span><span class="toc-page">${num(e.page + 1)}</span></button>${edit}</div>`);
    });
    const src = this.pdfOutline && this.pdfOutline.length >= 3 ? t('tocFromPdf') : t('tocNote');
    box.innerHTML = this._bookmarksHtml() + `
      <div class="toc-tools">
        <input type="search" id="toc-search" autocomplete="off" placeholder="${esc(t('tocSearch'))}" value="${esc(this.tocQuery || '')}">
        <button type="button" class="toc-tool" id="toc-expand" aria-label="${esc(t('tocExpandAll'))}" title="${esc(t('tocExpandAll'))}">⊞</button>
        <button type="button" class="toc-tool" id="toc-collapse" aria-label="${esc(t('tocCollapseAll'))}" title="${esc(t('tocCollapseAll'))}">⊟</button>
        <button type="button" class="toc-tool${this.tocEdit ? ' on' : ''}" id="toc-editmode" aria-pressed="${this.tocEdit}" aria-label="${esc(t('tocEditMode'))}" title="${esc(t('tocEditMode'))}">✎</button>
      </div>
      ${title ? `<p class="toc-doc">${esc(title.title)}</p>` : ''}
      <div class="toc-tree" id="toc-tree">${rows.join('') || `<p class="nav-msg">${esc(t('tocNoMatch'))}</p>`}</div>
      <p class="nav-note">${esc(src)}${this.indexer.complete ? '' : ' ' + esc(t('partialIndex', { d: num(this.indexer.done), p: num(this.indexer.total) }))}${this.tocEdit ? ' ' + esc(t('tocEditHelp')) : ''}</p>`;
    // the rows were rebuilt: mark the current section again (its folded parent if needed) and remember it, so the
    // next scroll compares against what is really shown (v3.2: a stale value left no row marked)
    this.updateTocCurrent(true, false);
    box.scrollTop = keepScroll;
    const inp = $('toc-search');
    if (inp) {
      inp.addEventListener('input', () => { this.tocQuery = inp.value; clearTimeout(this._tocT); this._tocT = setTimeout(() => { this.renderToc(); const n = $('toc-search'); if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); } }, 220); });
    }
  }

  _currentTocIndex(toc) {
    const pos = this.viewer.getPosition();
    if (!pos || !toc.length) return -1;
    const pg = this.viewer.pages[pos.index];
    // a little below the top edge, so the section whose heading has just scrolled under the toolbar counts
    const y = pg ? pos.ny * pg.hPts + 40 / (this.viewer.scale || 1) : 0;
    const e = entryAt(toc, pos.index, y);
    return e ? toc.indexOf(e) : -1;
  }
  /** Keep the highlighted "current section" in step with scrolling (cheap: only when the outline is visible). */
  updateTocCurrent(force = false, scroll = true) {
    if (!this.isOpen || this.tab !== 'toc' || !this._toc) return;
    const cur = this._currentTocIndex(this._toc);
    if (cur === this._tocCur && !force) return;
    this._tocCur = cur;
    const tree = $('toc-tree'); if (!tree) return;
    tree.querySelectorAll('.toc-item.cur').forEach((el) => el.classList.remove('cur'));
    // if the section itself is folded away, mark its nearest visible ancestor
    const parents = treeOf(this._toc);
    for (let k = cur; k >= 0; k = parents[k]) { const el = tree.querySelector(`.toc-item[data-i="${k}"]`); if (el) { el.classList.add('cur'); if (scroll) el.scrollIntoView({ block: 'nearest' }); break; } }
  }

  /** Jump to a heading: exact position, heading line highlighted briefly; Back returns. */
  goToHeading(e) {
    const page = this.viewer.pages[e.page];
    if (!page) return;
    this.pushBack();
    const W = page.wPts, H = page.hPts;
    const rect = { x0: Math.max(0, (e.x0 || W * 0.08) / W - 0.01), y0: Math.max(0, e.y0 / H), x1: 0.94, y1: Math.min(1, Math.max(e.y1, e.y0 + 8) / H) };
    const prev = this.input.searchHighlight;
    const hl = { page: e.page, rectsN: [rect], heading: true };
    this.input.searchHighlight = hl;
    if (prev && prev.page !== e.page) this.input.redrawPage(prev.page);
    if (this.isNarrow()) this.close();
    requestAnimationFrame(() => { this.viewer.scrollToRect(e.page, rect, 0.12); this.input.redrawPage(e.page); });
    clearTimeout(this._hlT);
    this._hlT = setTimeout(() => { if (this.input.searchHighlight === hl) { this.input.searchHighlight = null; this.input.redrawPage(e.page); } }, 2600);
  }

  async _editHeading(i) {
    const e = this._toc[i];
    if (!e || !this.actionSheet) return;
    const ed = this.tocEdits[e.id] || {};
    const a = await this.actionSheet(`${e.label} ${e.title}`.trim().slice(0, 80), [
      ['rename', t('tocRename')], [ed.hidden ? 'show' : 'hide', t(ed.hidden ? 'tocShow' : 'tocHide')],
      ['in', t('tocIndent')], ['out', t('tocOutdent')], ...(this.tocEdits[e.id] ? [['reset', t('tocReset')]] : []),
    ]);
    if (!a) return;
    const cur = { ...ed };
    if (a === 'rename') {
      const r = await this.dialog({ title: t('tocRename'), ok: t('save'), input: { type: 'text', value: `${e.label} ${e.title}`.trim() } });
      if (!r.ok || !r.value.trim()) return;
      cur.title = r.value.trim().slice(0, 200);
    } else if (a === 'hide') cur.hidden = true;
    else if (a === 'show') delete cur.hidden;
    else if (a === 'in') cur.level = Math.min(8, e.level + 1);
    else if (a === 'out') cur.level = Math.max(1, e.level - 1);
    if (a === 'reset') delete this.tocEdits[e.id]; else this.tocEdits[e.id] = cur;
    if (this.changed) this.changed();
    this.renderToc();
  }

  _onTocClick(e) {
    if (e.target.closest('#btn-bookmark')) { this.toggleBookmark(); return; }
    const del = e.target.closest('[data-bmdel]');
    if (del) { this.toggleBookmark(+del.dataset.bmdel); return; }
    const bm = e.target.closest('[data-bm]');
    if (bm) { this.pushBack(); this.viewer.goToPage(+bm.dataset.bm); if (this.isNarrow()) this.close(); return; }
    if (e.target.closest('#toc-transcribe')) { this.transcribe(); return; }
    if (e.target.closest('#toc-expand')) { const p = treeOf(this._toc || []); p.forEach((k) => { if (k >= 0) this.tocOpen.add(this._toc[k].id); }); this.renderToc(); return; }
    if (e.target.closest('#toc-collapse')) { this.tocOpen.clear(); this.renderToc(); return; }
    if (e.target.closest('#toc-editmode')) { this.tocEdit = !this.tocEdit; this.renderToc(); return; }
    const ed = e.target.closest('[data-e]');
    if (ed) { this._editHeading(+ed.dataset.e); return; }
    const tw = e.target.closest('[data-g]');
    if (tw) { const id = this._toc[+tw.dataset.g].id; this.tocOpen.has(id) ? this.tocOpen.delete(id) : this.tocOpen.add(id); this.renderToc(); return; }
    const b = e.target.closest('[data-t]');
    if (!b) return;
    const entry = this._toc[+b.dataset.t];
    if (!entry) return;
    this.goToHeading(entry);
    this._addHistory({ kind: 'passage', page: entry.page, label: `${t('page')} ${entry.page + 1} · ${entry.label || entry.title}`, snippet: entry.title, matches: [], source: 'toc' });
  }

  /** Embedded PDF bookmarks (if the file has an outline): the author's own table of contents. */
  async loadPdfOutline() {
    this.pdfOutline = null;
    const pdf = this.viewer.pdf;
    if (!pdf || this.viewer.kind !== 'pdf' || !pdf.getOutline) return;
    const docId = this.viewer.docId;
    try {
      const outline = await pdf.getOutline();
      if (!outline || !outline.length) return;
      const out = [];
      const walk = async (items, level) => {
        for (const it of items) {
          if (out.length > 1500) return;
          let dest = it.dest;
          if (typeof dest === 'string') dest = await pdf.getDestination(dest);
          let page = -1, y = 0;
          if (Array.isArray(dest) && dest[0]) {
            try { page = typeof dest[0] === 'object' ? await pdf.getPageIndex(dest[0]) : dest[0]; } catch (_) { page = -1; }
            const pg = this.viewer.pages[page];
            if (pg && dest[1] && dest[1].name === 'XYZ' && typeof dest[3] === 'number') y = Math.max(0, pg.hPts - dest[3]);
            else if (pg && dest[1] && /^FitB?H$/.test(dest[1].name) && typeof dest[2] === 'number') y = Math.max(0, pg.hPts - dest[2]);
          }
          // every reference is checked against the real document: entries pointing nowhere are dropped
          if (Number.isInteger(page) && page >= 0 && page < this.viewer.pageCount && it.title && it.title.trim()) {
            out.push({ id: `pdf:${page}:${Math.round(y)}:${out.length}`, level, label: '', title: it.title.trim().slice(0, 200), page, y0: y, y1: y + 14, x0: 0, conf: 1, source: 'pdf' });
          }
          if (it.items && it.items.length && level < 7) await walk(it.items, level + 1);
        }
      };
      await walk(outline, 1);
      if (docId !== this.viewer.docId) return;
      out.sort((a, b) => a.page - b.page || a.y0 - b.y0);
      this.pdfOutline = out;
      this._tocInit = false; this.tocOpen.clear();
      if (this.tab === 'toc' && this.isOpen) this.renderToc();
    } catch (_) { this.pdfOutline = null; }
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
