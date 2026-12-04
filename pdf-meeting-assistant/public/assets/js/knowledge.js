// v2.3 Knowledge Centre (មជ្ឈមណ្ឌលចំណេះដឹង): search and ask across the whole saved library.
//  - «Search on this device» reads only the text kept on the device (text layer, Word text, on-device OCR): no request.
//  - «Ask AI» sends the question, then ONLY the passages chosen by the device search (never whole documents).
//    Restricted documents are left out before anything is sent; confidential ones are named and need a yes.
//  - Every statement of an answer cites numbered sources with a quote; each quote is checked here against the
//    original text and marked when it is not found.
import { t, num } from './i18n.js';
import * as K from './klib.js';
import * as SP from './speak.js';
import * as DI from './docintel.js';
import * as M from './docmeta.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const WIDTH = { short: { max: 8, budget: 8000 }, std: { max: 12, budget: 14000 }, wide: { max: 16, budget: 22000 } };
const MODES = ['ask', 'summary', 'analyse', 'contradict', 'history'];

export class Knowledge {
  /** c: {library, postJson, dialog, toast, openDoc(id, page), withAiDocs(ids, fn), online(), errText(code)} */
  constructor(c) {
    this.c = c;
    this.docs = [];            // prepared documents with text (memory only, dropped on close / lock)
    this.skipped = { noText: [], cloud: [], partial: [] };
    this.res = null;           // last device search
    this.answer = null;        // last AI answer (with its sources)
    this.mode = 'ask'; this.width = 'std';
    this.off = new Set();      // documents unticked for the AI question
    this._expand = new Map(); this._answers = new Map(); this._seen = new Map();
    this.history = [];
    this._bind();
  }
  get isOpen() { return !!$('kview') && !$('kview').hidden; }

  /** o.only: {ids, name} limits searching and asking to one project's documents; o.mode / o.question prefill. */
  async open(o = {}) {
    $('kview').hidden = false;
    document.getElementById('app').classList.add('view-know');
    if (typeof o.folder === 'string') { o = { ...o, only: null }; this._wantFolder = o.folder; }
    if ('only' in o) { this.only = o.only && o.only.ids ? { ids: new Set(o.only.ids), name: o.only.name || '', pid: o.only.pid || '' } : null; this.res = null; this.answer = null; this._renderHistory(); }
    if (this.c.ready) await this.c.ready();
    this._renderShell();
    if (this._wantFolder != null) { $('k-folder').value = this._wantFolder; this._wantFolder = null; }
    this._scopeLine();
    if (o.mode && MODES.includes(o.mode)) { this.mode = o.mode; $('k-mode').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x.dataset.v === o.mode)); }
    if (typeof o.question === 'string') $('k-q').value = o.question;
    if ('only' in o) { this._renderAnswer(); this._renderResults(); }
    await this._loadPrefs(); this._prefsLine();
    await this.load();
    this._status();
    $('k-q').focus({ preventScroll: true });
  }
  close() {
    if ($('kview')) $('kview').hidden = true;
    document.getElementById('app')?.classList.remove('view-know');
  }
  /** Forget the decrypted texts (app locked). */
  drop() { this.docs = []; this.res = null; this.answer = null; this._seen.clear(); this._answers.clear(); this.prefs = null; SP.stop(); if (this.isOpen) this.close(); }

  // ------------------------------------------------------------------ the library's text
  async load() {
    const lib = this.c.library;
    if (!lib.active) { this.docs = []; return; }
    const docs = [], noText = [], cloud = [], partial = [];
    const metas = lib.all.filter((d) => !M.inBin(d));
    let i = 0;
    for (const d of metas) {
      const rec = await lib.textRecord(d.id);
      if (!rec || !rec.t || rec.source === 'none') { (d.remote && !rec ? cloud : noText).push(d.id); continue; }
      const old = this._seen.get(d.id);
      const meta = { id: d.id, title: d.title || d.name || '', tags: d.tags || [], folder: d.folder || '', category: d.category || '', cls: d.classification || 'normal',
        date: /^\d{4}-\d{2}-\d{2}$/.test(d.docDate || '') ? d.docDate : '', added: d.createdAt || 0, ocr: rec.source === 'ocr', unc: rec.uncertain || [] };
      if (old && old.at === rec.at) { Object.assign(old.doc, meta); docs.push(old.doc); }
      else {
        const doc = K.prepare({ ...meta, text: rec.t, pages: rec.pages || 0, po: rec.po || null, number: DI.documentNumber(rec.t) || '' });
        this._seen.set(d.id, { at: rec.at, doc }); docs.push(doc);
      }
      // partly searchable: cut at the size limit (records made before v2.3 stopped at 40 000 characters), or pages without text
      if (rec.cut || (!rec.cut && rec.t.length === 40000) || (rec.empty && rec.empty.length)) partial.push(d.id);
      if (++i % 40 === 0) { this._status(t('kLoading', { n: num(i), m: num(metas.length) })); await new Promise((r) => setTimeout(r)); }
    }
    this.docs = docs; this.skipped = { noText, cloud, partial };
  }
  _meta(id) { return this.c.library.all.find((x) => x.id === id); }
  /** Never sent to the AI: restricted by its own label, or filed in a project whose rule is «never». */
  _never(d) { const m = this._meta(d.id); return m ? (this.c.aiPerm ? this.c.aiPerm(m) : M.aiPermission(m)) === 'never' : d.cls === 'restricted'; }
  _scope() {
    const f = $('k-folder').value, c = $('k-cat').value, a = $('k-from').value, b = $('k-to').value;
    const only = this.only ? this.only.ids : null;
    return this.docs.filter((d) => (!only || only.has(d.id)) && (!f || d.folder === f || d.folder.startsWith(f + '/')) && (!c || d.category === c)
      && (!a || (d.date && d.date >= a)) && (!b || (d.date && d.date <= b)));
  }

  // ------------------------------------------------------------------ search on the device
  search(extra = []) {
    const q = $('k-q').value.trim();
    if (!q) return null;
    const t0 = performance.now();
    const scope = this._scope();
    const r = K.searchLibrary(scope, q, { extra, limit: 60, perDoc: 3 });
    this.res = { ...r, question: q, extra, ms: Math.round(performance.now() - t0), scope: scope.length };
    this._renderResults();
    return this.res;
  }

  // ------------------------------------------------------------------ ask the AI
  /** What would be sent: sources from allowed, ticked documents; plus what was left out and why. */
  plan() {
    const never = new Set(), allowed = [];
    for (const h of this.res ? this.res.hits : []) {
      const m = this._meta(h.id); if (!m) continue;
      if ((this.c.aiPerm ? this.c.aiPerm(m) : M.aiPermission(m)) === 'never') { never.add(h.id); continue; }
      if (this.off.has(h.id)) continue;
      allowed.push(h);
    }
    const w = WIDTH[this.width] || WIDTH.std;
    const sources = K.pickSources(allowed, { budget: w.budget, max: w.max, perDoc: this.mode === 'ask' ? 3 : 2, maxDocs: this.mode === 'ask' ? 8 : 10 });
    if (this.mode === 'history') {                               // oldest document first, so the account reads in order
      const when = (id) => { const d = this.docs.find((x) => x.id === id); return d ? d.date || new Date(d.added || 0).toISOString().slice(0, 10) : ''; };
      sources.sort((x, y) => when(x.id).localeCompare(when(y.id)) || x.n - y.n).forEach((x, i) => { x.n = i + 1; });
    }
    return { sources, never: [...never], chars: sources.reduce((a, s) => a + s.text.length, 0), docs: new Set(sources.map((s) => s.id)).size };
  }
  async ask() {
    const q = $('k-q').value.trim();
    if (!q) return;
    if (!this.c.online()) { this.c.toast(t('kNeedNet'), 6000); return; }
    this._busy(true, t('kThinking'));
    try {
      // 1) wider search terms from the QUESTION ONLY (no document content); cached per question
      let extra = this._expand.get(q);
      if (!extra && $('k-expand').checked) {
        try { const ex = await this.c.postJson('api/search-expand.php', { query: q.slice(0, 300), noOpenDoc: true }); extra = (ex && ex.terms) || []; } catch (e) { if (e && e.code === 'not_allowed') { this._busy(false); return; } extra = []; }
        this._expand.set(q, extra);
      }
      this.search(extra || []);
      const plan = this.plan();
      if (!plan.sources.length) { this.answer = { none: true, never: plan.never, question: q, mode: this.mode }; this._renderAnswer(); return; }
      if (this.mode !== 'ask' && plan.docs < 2) { this.answer = { needTwo: true, never: plan.never, question: q, mode: this.mode }; this._renderAnswer(); return; }
      const key = [q, this.mode, JSON.stringify(this._prefsBody() || ''), ...plan.sources.map((s) => s.id + ':' + s.start)].join('|');
      let data = this._answers.get(key), cached = !!data;
      if (!data) {
        const body = { question: q.slice(0, 600), mode: this.mode, noOpenDoc: true, ...(this._prefsBody() ? { prefs: this._prefsBody() } : {}), sources: plan.sources.map((s) => { const d = this.docs.find((x) => x.id === s.id); return { n: s.n, title: (d.title || '').slice(0, 200), date: d.date || '', page: s.page || 0, text: s.text }; }) };
        // 2) the passages: every document they come from is checked (confidential → asks, naming them)
        data = await this.c.withAiDocs([...new Set(plan.sources.map((s) => s.id))], () => this.c.postJson('api/knowledge.php', body));
        this._answers.set(key, data);
      }
      // 3) check every quote against the original passage
      const byN = new Map(plan.sources.map((s) => [s.n, s]));
      const points = (data.points || []).map((p) => ({ ...p, sources: (p.sources || []).filter((c) => byN.has(c.n)).map((c) => ({ ...c, ok: K.verifyQuote(c.quote, byN.get(c.n).text) })) })).filter((p) => p.sources.length);
      this.answer = { question: q, mode: this.mode, answered: !!data.answered, text: data.answer || '', missing: data.missing || '', points, sources: plan.sources, never: plan.never, meta: data.meta || null, cached, chars: plan.chars, at: Date.now() };
      this._renderAnswer();
      this._remember();
    } catch (e) {
      if (!(e && e.code === 'not_allowed')) this.c.toast(this.c.errText(e && e.code), 7000);
    } finally { this._busy(false); }
  }

  // ------------------------------------------------------------------ saved preferences (wording, terms, length)
  // Plain saved instructions the user wrote and can read, change or delete — sent with each question. The AI is
  // not trained or changed by them.
  async _loadPrefs() { try { this.prefs = (await this.c.library.vault.kvGet('kc:prefs')) || null; } catch (_) { this.prefs = null; } }
  _prefsBody() { const p = this.prefs; if (!p) return null; const o = { length: p.length || '', terms: (p.terms || '').slice(0, 600), notes: (p.notes || '').slice(0, 600) }; return o.length || o.terms || o.notes ? o : null; }
  async editPrefs() {
    const p = this.prefs || {};
    const r = await this.c.dialog({ title: t('kPrefs'), ok: t('save'), html: `<p class="muted">${esc(t('kPrefsNote'))}</p>
      <label class="k-pref">${esc(t('kPrefLen'))}<select id="kp-len"><option value="">${esc(t('kPrefLen_'))}</option>${['short', 'detailed'].map((v) => `<option value="${v}"${p.length === v ? ' selected' : ''}>${esc(t('kPrefLen_' + v))}</option>`).join('')}</select></label>
      <label class="k-pref">${esc(t('kPrefTerms'))}<textarea id="kp-terms" rows="3" maxlength="600">${esc(p.terms || '')}</textarea></label>
      <label class="k-pref">${esc(t('kPrefNotes'))}<textarea id="kp-notes" rows="3" maxlength="600">${esc(p.notes || '')}</textarea></label>
      <label class="k-check"><input type="checkbox" id="kp-del"> ${esc(t('kPrefDelete'))}</label>` });
    if (!r.ok) return;
    const v = (id) => ($(id) ? $(id).value.trim() : '');
    try {
      if ($('kp-del') && $('kp-del').checked) { this.prefs = null; await this.c.library.vault.kvDel('kc:prefs'); }
      else { this.prefs = { length: v('kp-len'), terms: v('kp-terms'), notes: v('kp-notes'), at: Date.now() }; await this.c.library.vault.kvSet('kc:prefs', this.prefs); }
      this.c.toast(t('saved'));
    } catch (_) { this.c.toast(t('err_api_error')); }
    this._prefsLine();
  }
  _scopeLine() { const el = $('k-scope'); if (!el) return; el.hidden = !this.only; el.innerHTML = this.only ? `<span class="lib-badge">${esc(t('kScope', { name: this.only.name }))}</span> <button type="button" class="link-btn" id="k-scope-clear">${esc(t('kScopeClear'))}</button>` : ''; }
  _prefsLine() { const el = $('k-prefs-state'); if (el) el.textContent = this._prefsBody() ? t('kPrefsOn') : ''; }

  // ------------------------------------------------------------------ reading the answer aloud (device voices only)
  // Only a voice that runs ON the device is used (localService): nothing is sent to a speech service.
  _voice() { return SP.supported(); }   // v3.2: the button is offered wherever speech exists; a missing Khmer voice is explained
  speak() {
    const a = this.answer;
    if (!a || !a.text) return;
    const b = $('k-speak');
    const r = SP.speak(a.text, { id: 'k', onState: (st) => { if (b) b.textContent = t(st === 'playing' || st === 'paused' ? 'speakStop' : 'kSpeak'); } });
    if (r === 'no-voice') this.c.toast(t('speakNoVoice'), 7000);
  }

  async _remember() {
    const a = this.answer; if (!a || !a.answered) return;
    const pj = this.only && this.only.pid ? { pid: this.only.pid, pname: this.only.name } : {};
    const item = { ...pj, q: a.question, mode: a.mode, at: a.at, text: a.text, points: a.points, sources: a.sources.map((s) => ({ n: s.n, id: s.id, page: s.page })) };
    this.history = [item, ...this.history.filter((h) => !(h.q === item.q && h.mode === item.mode && (h.pid || '') === (item.pid || '')))].slice(0, 60);
    try { await this.c.library.vault.kvSet('kc:history', { items: this.history }); } catch (_) { /* not fatal */ }
    this._renderHistory();
  }
  async _loadHistory() { try { const r = await this.c.library.vault.kvGet('kc:history'); this.history = (r && r.items) || []; } catch (_) { this.history = []; } }

  // ------------------------------------------------------------------ relationship map
  async showMap(id) {
    const center = this.docs.find((d) => d.id === id); if (!center) return;
    this._busy(true, t('kMapBusy'));
    await new Promise((r) => setTimeout(r));
    const grams = new Map(); const g = (d) => { if (!grams.has(d.id)) grams.set(d.id, DI.grams(d.text, 2500)); return grams.get(d.id); };
    const items = this.docs.map((d) => ({ id: d.id, text: d.text, tags: d.tags, folder: d.folder, number: d.number }));
    const byId = new Map(items.map((x) => [x.id, x]));
    const relatedOf = (x) => DI.related(byId.get(x), items, { limit: 8, gramsOf: (it) => g(byId.get(it.id)) });
    const map = K.relationMap({ id }, relatedOf, { depth: 2 });
    this._busy(false);
    const S = 640, R = S / 2 - 70, pos = (n) => [S / 2 + n.x * R, S / 2 + n.y * R];
    const title = (x) => { const d = this.docs.find((y) => y.id === x); return d ? d.title : '?'; };
    const short = (s) => (s.length > 22 ? s.slice(0, 21) + '…' : s);
    const why = (w) => (w || []).map((x) => t('rel_' + x.k, { v: x.k === 'similar' ? num(x.v) : x.v })).join(' · ');
    const nodeById = new Map(map.nodes.map((n) => [n.id, n]));
    const svg = `<svg class="k-map" viewBox="0 0 ${S} ${S}" role="img" aria-label="${esc(t('kMap'))}">` +
      map.edges.map((e) => { const [x1, y1] = pos(nodeById.get(e.a)), [x2, y2] = pos(nodeById.get(e.b)); const strong = (e.why || []).some((w) => w.k === 'ref' || w.k === 'refBy'); return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="${strong ? 'k-e-ref' : 'k-e'}"><title>${esc(why(e.why))}</title></line>`; }).join('') +
      map.nodes.map((n) => { const [x, y] = pos(n); return `<g class="k-node k-l${n.level}" data-id="${esc(n.id)}" tabindex="0" role="button"><circle cx="${x}" cy="${y}" r="${n.level ? 9 : 13}"/><text x="${x}" y="${y + (n.level ? 24 : 30)}" text-anchor="middle">${esc(short(title(n.id)))}</text><title>${esc(title(n.id))}</title></g>`; }).join('') + '</svg>';
    const list = map.edges.filter((e) => e.a === id || e.b === id).map((e) => { const o = e.a === id ? e.b : e.a; return `<li><button type="button" class="link-btn k-open" data-id="${esc(o)}">${esc(title(o))}</button> <small class="muted">${esc(why(e.why))}</small></li>`; }).join('');
    const html = map.nodes.length > 1 ? `<p class="muted">${esc(t('kMapNote'))}</p>${svg}<ul class="k-maplist">${list}</ul>` : `<p>${esc(t('libNoRelated'))}</p>`;
    const p = this.c.dialog({ title: t('kMapTitle', { name: center.title }), html, cancel: null, wide: true });
    const body = $('dialog-body');
    const onClick = (e) => { const n = e.target.closest('[data-id]'); if (!n) return; const nid = n.dataset.id; $('dialog-ok').click(); if (n.classList.contains('k-open') || nid === id) this._open(nid, 0); else setTimeout(() => this.showMap(nid), 50); };
    body.addEventListener('click', onClick);
    await p; body.removeEventListener('click', onClick);
  }

  async _open(id, page) { this.close(); this.c.setNav('docs'); await this.c.openDoc(id, page > 0 ? page - 1 : null); }

  // ------------------------------------------------------------------ screen
  _renderShell() {
    if (this._shell) { this._filters(); return; }
    this._shell = true;
    $('kview').innerHTML = `
      <header class="k-head"><h2 id="k-title">${esc(t('kTitle'))}</h2><p class="muted k-sub">${esc(t('kSub'))}</p></header>
      <div class="k-main">
        <form class="k-form" id="k-form">
          <textarea id="k-q" rows="2" maxlength="600" placeholder="${esc(t('kPlaceholder'))}" enterkeyhint="search"></textarea>
          <div class="k-row">
            <button type="submit" class="btn-secondary" id="k-search"><svg><use href="#i-search"/></svg><span>${esc(t('kSearch'))}</span></button>
            <button type="button" class="btn-primary" id="k-ask"><svg><use href="#i-chat"/></svg><span>${esc(t('kAsk'))}</span></button>
            <div class="seg k-mode" id="k-mode" role="group">${MODES.map((m) => `<button type="button" data-v="${m}"${m === this.mode ? ' class="on"' : ''}>${esc(t('kMode_' + m))}</button>`).join('')}</div>
          </div>
          <details class="k-opts"><summary>${esc(t('kOptions'))}</summary>
            <div class="k-optgrid">
              <label>${esc(t('libFolder'))}<select id="k-folder"></select></label>
              <label>${esc(t('libCategory'))}<select id="k-cat"></select></label>
              <label>${esc(t('kFrom'))}<input type="date" id="k-from"></label>
              <label>${esc(t('kTo'))}<input type="date" id="k-to"></label>
              <label>${esc(t('kWidth'))}<select id="k-width"><option value="short">${esc(t('kWidth_short'))}</option><option value="std" selected>${esc(t('kWidth_std'))}</option><option value="wide">${esc(t('kWidth_wide'))}</option></select></label>
              <label class="k-check"><input type="checkbox" id="k-expand" checked> ${esc(t('kExpand'))}</label>
              <div class="k-check"><button type="button" class="btn-secondary" id="k-prefs">${esc(t('kPrefs'))}</button> <span class="muted" id="k-prefs-state"></span></div>
            </div>
          </details>
          <p class="k-scope" id="k-scope" hidden></p>
          <p class="muted k-status" id="k-status" aria-live="polite"></p>
        </form>
        <div class="k-busy" id="k-busy" hidden><span class="spin"></span><span id="k-busy-text"></span></div>
        <section class="k-answer" id="k-answer" hidden></section>
        <section class="k-results" id="k-results"></section>
        <section class="k-history" id="k-history"></section>
      </div>`;
    this._filters();
    this._loadHistory().then(() => this._renderHistory());
  }
  _filters() {
    const lib = this.c.library;
    // v3.4.1: every folder level (a question on "A" covers "A/B" too), not only the folders holding documents directly
    const set = new Set();
    for (const d of lib.all) { if (M.inBin(d) || !d.folder) continue; for (let f = M.normFolder(d.folder); f; f = M.parentOf(f)) set.add(f); }
    if (this._wantFolder) set.add(this._wantFolder);
    const folders = [...set].sort();
    const cur = $('k-folder').value, curC = $('k-cat').value;
    $('k-folder').innerHTML = `<option value="">${esc(t('kAllDocs'))}</option>` + folders.map((f) => `<option value="${esc(f)}">${esc(f)}</option>`).join('');
    $('k-cat').innerHTML = `<option value="">${esc(t('kAllCats'))}</option>` + DI.CATEGORIES.map((c) => `<option value="${esc(c)}">${esc(t('cat_' + c))}</option>`).join('');
    $('k-folder').value = folders.includes(cur) ? cur : ''; $('k-cat').value = curC || '';
  }
  _status(msg) {
    if (!$('k-status')) return;
    if (msg) { $('k-status').textContent = msg; return; }
    const s = this.skipped, lib = this.c.library;
    if (!lib.active) { $('k-status').textContent = t('kNeedLib'); return; }
    const never = this.docs.filter((d) => this._never(d)).length;
    const parts = [t('kStatus', { n: num(this.docs.length) })];
    if (s.noText.length) parts.push(t('kNoText', { n: num(s.noText.length) }));
    if (s.cloud.length) parts.push(t('kCloud', { n: num(s.cloud.length) }));
    if (s.partial.length) parts.push(t('kPartial', { n: num(s.partial.length) }));
    if (never) parts.push(t('kNever', { n: num(never) }));
    $('k-status').textContent = parts.join(' · ');
  }
  _busy(on, text) { $('k-busy').hidden = !on; $('k-busy-text').textContent = text || ''; $('k-ask').disabled = !!on; }
  _mark(text, terms) {
    const hs = K.highlights(text, terms); let out = '', at = 0;
    for (const [a, b] of hs) { out += esc(text.slice(at, a)) + '<mark>' + esc(text.slice(a, b)) + '</mark>'; at = b; }
    return out + esc(text.slice(at));
  }
  _snippet(h, q) {
    const text = h.p.text.replace(/\s*\n\s*/g, ' · ');
    const terms = h.terms.length ? h.terms : [q.core.slice(0, 12)];
    const first = K.highlights(text, terms)[0];
    const a = Math.max(0, (first ? first[0] : 0) - 90), b = Math.min(text.length, a + 330);
    return (a > 0 ? '…' : '') + this._mark(text.slice(a, b), terms) + (b < text.length ? '…' : '');
  }
  _badges(d) {
    const m = this._meta(d.id) || {};
    return (d.cls && d.cls !== 'normal' ? `<span class="lib-badge cl-${esc(d.cls)}">${esc(t('cl_' + d.cls))}</span>` : '') + (d.date ? `<span class="muted">${esc(d.date)}</span>` : '') + (d.ocr ? `<span class="muted">${esc(t('kOcr'))}</span>` : '') + (m.remote ? `<span class="muted">${esc(t('syncCloud'))}</span>` : '');
  }
  _renderResults() {
    const r = this.res, el = $('k-results');
    if (!r) { el.innerHTML = ''; return; }
    if (!r.hits.length) { el.innerHTML = `<p class="k-none">${esc(t('kNoResults', { n: num(r.scope) }))}</p>`; return; }
    const groups = new Map();
    for (const h of r.hits) { if (!groups.has(h.id)) groups.set(h.id, []); groups.get(h.id).push(h); }
    el.innerHTML = `<h3>${esc(t('kResults', { n: num(groups.size), m: num(r.scanned.passages), ms: num(r.ms) }))}</h3>` +
      (r.extra && r.extra.length ? `<p class="muted k-terms">${esc(t('kTermsUsed'))} ${r.extra.map((x) => `<span class="chip">${esc(x)}</span>`).join(' ')}</p>` : '') +
      '<ul class="k-list">' + [...groups].map(([id, hs]) => {
        const d = this.docs.find((x) => x.id === id), never = this._never(d);
        return `<li class="k-doc" data-id="${esc(id)}"><div class="k-doc-head">
          <label class="k-inc" title="${esc(t(never ? 'kNeverOne' : 'kInclude'))}"><input type="checkbox" class="k-tick" data-id="${esc(id)}"${never ? ' disabled' : this.off.has(id) ? '' : ' checked'}></label>
          <button type="button" class="link-btn k-open" data-id="${esc(id)}" data-page="${hs[0].p.page || 0}">${esc(d.title)}</button>${this._badges(d)}
          <button type="button" class="link-btn k-rel" data-id="${esc(id)}">${esc(t('kMap'))}</button></div>` +
          hs.map((h) => `<button type="button" class="k-hit k-open" data-id="${esc(id)}" data-page="${h.p.page || 0}">${h.p.page ? `<span class="k-page">${esc(t('kPage', { n: num(h.p.page) }))}</span>` : ''}<span class="k-snip">${this._snippet(h, r.q)}</span></button>`).join('') + '</li>';
      }).join('') + '</ul>';
  }
  _renderAnswer() {
    const a = this.answer, el = $('k-answer');
    if (!a) { el.hidden = true; return; }
    el.hidden = false;
    const title = (id) => { const d = this.docs.find((x) => x.id === id); return d ? d.title : '?'; };
    const neverLine = a.never && a.never.length ? `<p class="k-warn"><svg><use href="#i-lock"/></svg>${esc(t('kNeverSent', { n: num(a.never.length), names: a.never.map(title).join(', ') }))}</p>` : '';
    if (a.none || a.needTwo) { el.innerHTML = `<h3>${esc(t('kMode_' + a.mode))}</h3><p>${esc(t(a.needTwo ? 'kNeedTwo' : 'kNothingToSend'))}</p>${neverLine}`; return; }
    const byN = new Map(a.sources.map((s) => [s.n, s]));
    const cite = (s) => esc(s).replace(/\[(\d+)\]/g, (m, n) => (byN.has(+n) ? `<button type="button" class="k-cite" data-n="${n}">${num(+n)}</button>` : ''));
    const unsure = (s) => { const d = this.docs.find((x) => x.id === s.id); return !!(d && d.unc && d.unc.length && (!s.page || d.unc.includes(s.page))); };
    const bad = a.points.reduce((n, p) => n + p.sources.filter((c) => !c.ok).length, 0);
    el.innerHTML = `<h3>${esc(t('kMode_' + a.mode))}${a.cached ? ` <small class="muted">${esc(t('kCached'))}</small>` : ''}</h3>` +
      (a.answered ? `<div class="k-text">${cite(a.text).replace(/\n/g, '<br>')}</div>${this._voice() ? `<button type="button" class="btn-secondary k-speakbtn" id="k-speak">${esc(t('kSpeak'))}</button>` : ''}` : `<p class="k-notfound">${esc(t('kNotFound'))}${a.missing ? ' ' + esc(a.missing) : ''}</p>`) +
      (a.points.length ? `<ol class="k-points">${a.points.map((p) => `<li class="k-point k-kind-${esc(p.kind)}"><span class="k-kind">${esc(t('kKind_' + p.kind))}</span>${p.date ? ` <span class="muted">${esc(p.date)}</span>` : ''} ${esc(p.text)}
        ${p.sources.map((c) => `<blockquote class="k-quote ${c.ok ? 'ok' : 'bad'}"><button type="button" class="k-cite" data-n="${c.n}">${num(c.n)}</button> «${esc(c.quote)}» <span class="k-ver">${esc(t(c.ok ? 'kQuoteOk' : 'kQuoteBad'))}</span></blockquote>`).join('')}</li>`).join('')}</ol>` : '') +
      (bad ? `<p class="k-warn"><svg><use href="#i-warn"/></svg>${esc(t('kQuoteWarn', { n: num(bad) }))}</p>` : '') + neverLine +
      `<details class="k-srcs" open><summary>${esc(t('kSources', { n: num(a.sources.length), m: num(new Set(a.sources.map((s) => s.id)).size), c: num(a.chars) }))}</summary><ol>${a.sources.map((s) => `<li id="k-src-${s.n}" value="${s.n}"><button type="button" class="link-btn k-open" data-id="${esc(s.id)}" data-page="${s.page || 0}">${esc(title(s.id))}${s.page ? ' — ' + esc(t('kPage', { n: num(s.page) })) : ''}</button>${unsure(s) ? ` <span class="k-kind k-unsure">${esc(t('kOcrUnsure'))}</span>` : ''}<p class="k-srctext">${esc(s.text.slice(0, 260))}${s.text.length > 260 ? '…' : ''}</p></li>`).join('')}</ol></details>` +
      `<p class="muted k-note">${esc(t('kAiNote'))}</p>`;
    el.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }
  /** Questions are grouped by project: inside a project only its own questions are listed; otherwise general
   *  questions first, then one group per project (newest first). Saved on this device only. */
  _renderHistory() {
    const el = $('k-history'); if (!el) return;
    const li = (h) => `<li><button type="button" class="link-btn k-again" data-i="${this.history.indexOf(h)}">${esc(h.q)}</button> <small class="muted">${esc(t('kMode_' + h.mode))} · ${esc(new Date(h.at).toLocaleDateString())}</small></li>`;
    const pid = this.only && this.only.pid;
    let body = '';
    if (pid) {
      const mine = this.history.filter((h) => h.pid === pid).slice(0, 12);
      body = mine.length ? `<h3>${esc(t('kHistoryProject', { name: this.only.name }))}</h3><ul class="k-hist" data-pid="${esc(pid)}">${mine.map(li).join('')}</ul>` : '';
    } else {
      const gen = this.history.filter((h) => !h.pid).slice(0, 12);
      const groups = new Map();
      for (const h of this.history) if (h.pid) { if (!groups.has(h.pid)) groups.set(h.pid, { name: this.c.projectName ? this.c.projectName(h.pid) || h.pname : h.pname, items: [] }); groups.get(h.pid).items.push(h); }
      body = (gen.length ? `<h3>${esc(t('kHistory'))}</h3><ul class="k-hist" data-pid="">${gen.map(li).join('')}</ul>` : '') +
        [...groups.entries()].map(([id, g]) => `<details class="k-hist-proj" data-pid="${esc(id)}"><summary>${esc(t('kHistoryProject', { name: g.name || '?' }))} <span class="lib-badge">${num(g.items.length)}</span></summary><ul class="k-hist">${g.items.slice(0, 12).map(li).join('')}</ul></details>`).join('');
    }
    el.innerHTML = body ? body + `<button type="button" class="link-btn" id="k-clear">${esc(t('kClearHistory'))}</button>` : '';
  }

  _bind() {
    const root = $('kview'); if (!root) return;
    root.addEventListener('submit', (e) => { e.preventDefault(); this.answer = null; this._renderAnswer(); this.search(); });
    root.addEventListener('change', (e) => {
      if (e.target.id === 'k-width') this.width = e.target.value;
      if (e.target.classList.contains('k-tick')) { if (e.target.checked) this.off.delete(e.target.dataset.id); else this.off.add(e.target.dataset.id); }
    });
    root.addEventListener('click', async (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.id === 'k-ask') return this.ask();
      if (b.id === 'k-prefs') return this.editPrefs();
      if (b.id === 'k-scope-clear') { this.only = null; this._scopeLine(); this.res = null; this.answer = null; this._renderAnswer(); this._renderResults(); this._renderHistory(); this._status(); return; }
      if (b.id === 'k-speak') return this.speak();
      if (b.parentElement && b.parentElement.id === 'k-mode') { this.mode = b.dataset.v; b.parentElement.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); return; }
      if (b.classList.contains('k-open')) return this._open(b.dataset.id, +b.dataset.page || 0);
      if (b.classList.contains('k-rel')) return this.showMap(b.dataset.id);
      if (b.classList.contains('k-cite')) { const li = $('k-src-' + b.dataset.n); if (li) { li.closest('details').open = true; li.scrollIntoView({ block: 'center', behavior: 'smooth' }); li.classList.add('flash'); setTimeout(() => li.classList.remove('flash'), 1500); } return; }
      if (b.classList.contains('k-again')) { const h = this.history[+b.dataset.i]; if (h) { if (h.pid && (!this.only || this.only.pid !== h.pid) && this.c.projectScope) { const sc = this.c.projectScope(h.pid); if (sc) { this.only = { ids: new Set(sc.ids), name: sc.name, pid: sc.pid }; this._scopeLine(); this._renderHistory(); } } $('k-q').value = h.q; this.mode = h.mode; $('k-mode').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x.dataset.v === h.mode)); this.search(); } return; }
      if (b.id === 'k-clear') { const r = await this.c.dialog({ title: t('kClearHistory'), html: `<p>${esc(t('kClearAsk'))}</p>`, ok: t('kClearHistory'), danger: true }); if (r.ok) { this.history = []; try { await this.c.library.vault.kvDel('kc:history'); } catch (_) { /* ignore */ } this._renderHistory(); } }
    });
    root.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && e.target.id === 'k-q') { e.preventDefault(); $('k-form').requestSubmit(); } });
  }
}
