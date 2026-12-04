// v2.6 official writing (សរសេរ) and v2.7 minutes from a meeting record.
//  - Drafts and templates are kept in the encrypted library (vault entry 'write') and synced like projects.
//  - A draft made from a library document is a COPY of its text: the original file is never changed.
//  - Every AI step is one explicit request (api/write.php). AI wording is never applied silently: suggestions are
//    checked against the text, shown one by one, and only the accepted ones are applied; the earlier wording is
//    kept as a version. Text written by the AI is labelled until the author marks it as checked.
//  - A draft's status (draft / under review / approved / final) is a label inside this app, not an official approval.
import { t, num } from './i18n.js';
import * as C from './writecore.js';
import * as SP from './speak.js';
import { verifyQuote } from './klib.js';
import { saveFile } from './scanner.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const when = (ms) => { try { return new Date(ms).toLocaleString(document.documentElement.lang === 'en' ? 'en-GB' : 'km-KH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); } catch (_) { return ''; } };
const AI_MAX = 12000;

export class Writer {
  /** c: {library, dialog, toast, actionSheet, busy, postJson, withAiDocs, aiPerm, errText, saved(), back(), importFiles(files), addTask(task)} */
  constructor(c) {
    this.c = c;
    this.w = C.normWrite(null);
    this.loaded = false; this.failed = false;
    this.id = null; this.panel = null; this._timer = 0;
    this._bind();
  }
  get isOpen() { return !!$('dview') && !$('dview').hidden; }
  get drafts() { return this.w.drafts; }
  get templates() { return this.w.templates; }
  draft(id = this.id) { return this.w.drafts.find((d) => d.id === id) || null; }
  get busy() { return this.isOpen && (!!this.id || !!document.querySelector('#dialog:not([hidden]) .w-form')); }

  // ------------------------------------------------------------------ storage
  async load() {
    const lib = this.c.library;
    if (!lib.active) { this.w = C.normWrite(null); this.loaded = false; return; }
    try { this.w = C.normWrite(await lib.vault.kvGet('write')); this.loaded = true; this.failed = false; }
    catch (_) { this.w = C.normWrite(null); this.loaded = false; this.failed = true; }     // unreadable: never overwritten
  }
  setData(v) { this.w = C.normWrite(v); this.loaded = true; this.failed = false; if (this.isOpen && !this.id) this.render(); }
  drop() { clearTimeout(this._timer); this.w = C.normWrite(null); this.loaded = false; this.id = null; this.panel = null; if (this.isOpen) this.close(); }
  async save() {
    if (!this.loaded || this.failed || !this.c.library.active) return false;
    const run = async () => {
      try { await this.c.library.vault.kvSet('write', { ...this.w, at: Date.now() }); if (this.c.saved) this.c.saved(); return true; }
      catch (_) { this.c.toast(t('saveFailStorage'), 7000); return false; }
    };
    this._q = (this._q || Promise.resolve()).then(run, run);
    return this._q;
  }
  async putDraft(d) {
    const n = C.normDraft({ ...d, updatedAt: Date.now() }), i = this.w.drafts.findIndex((x) => x.id === n.id);
    if (i >= 0) this.w.drafts[i] = n; else this.w.drafts.push(n);
    await this.save(); return n;
  }
  async putTemplate(x) {
    const n = C.normTemplate({ ...x, updatedAt: Date.now() }), i = this.w.templates.findIndex((y) => y.id === n.id);
    if (i >= 0) this.w.templates[i] = n; else this.w.templates.push(n);
    await this.save(); return n;
  }

  // ------------------------------------------------------------------ screen
  async open(o = {}) {
    if (!this.loaded) await this.load();
    $('dview').hidden = false;
    document.getElementById('app').classList.add('view-write');
    this.id = o.draft && this.draft(o.draft) ? o.draft : null; this.panel = null;
    this.render();
  }
  close() { this._flush(); if ($('dview')) $('dview').hidden = true; document.getElementById('app')?.classList.remove('view-write'); }
  render() {
    const root = $('dview'); if (!root) return;
    const d = this.id ? this.draft() : null;
    const head = `<header class="k-head"><button type="button" class="btn-secondary" id="d-back">‹ ${esc(t(d ? 'dAllDrafts' : 'wTitle'))}</button><h2 id="d-title-h">${esc(t('dTitle'))}</h2></header>`;
    root.innerHTML = head + `<div class="k-main w-main d-main">${this.failed ? `<p class="k-warn">${esc(t('wLoadFailed'))}</p>` : d ? this._editorHtml(d) : this._listHtml()}</div>`;
    if (d) this._afterEditor(d);
    else if (this.c.recorder && $('rec-sec')) this.c.recorder.mount($('rec-sec'));
  }
  _listHtml() {
    const ds = [...this.drafts].sort((a, b) => b.updatedAt - a.updatedAt), ts = [...this.templates].sort((a, b) => a.name.localeCompare(b.name));
    return `<div class="w-bar"><button type="button" class="btn-primary" id="d-new">＋ ${esc(t('dNew'))}</button>
        <button type="button" class="btn-secondary" id="d-ai">${esc(t('dAiDraft'))}</button>
        <button type="button" class="btn-secondary" id="d-minutes">${esc(t('dMinutes'))}</button>
        <button type="button" class="btn-secondary" id="d-reg">${esc(t('dReg'))} (${num(this.w.register.length)})</button></div>
      <p class="muted w-note">${esc(t('dIntro'))}</p>
      <section class="w-sec"><h3>${esc(t('dDrafts'))} (${num(ds.length)})</h3>${ds.length ? `<ul class="w-cards" id="d-list">${ds.map((d) => `<li><button type="button" class="w-card" data-draft="${esc(d.id)}"><b>${esc(d.title || t('dUntitled'))}</b>
          <span class="w-meta"><span class="lib-badge">${esc(t('dKind_' + d.kind))}</span> <span class="lib-badge d-st-${d.status}">${esc(t('dSt_' + d.status))}</span>${d.ai ? ` <span class="lib-badge cl-confidential">${esc(t('dAiBadge'))}</span>` : ''}</span>
          <span class="w-nums">${esc(when(d.updatedAt))}${d.source ? ' · ' + esc(t('dFromDoc', { name: d.source.name })) : ''}</span></button></li>`).join('')}</ul>` : `<p class="muted w-empty">${esc(t('dEmpty'))}</p>`}</section>
      <section class="w-sec"><div class="w-bar"><h3 class="w-grow">${esc(t('dTemplates'))} (${num(ts.length)})</h3><button type="button" class="btn-secondary" id="d-tpl-new">＋ ${esc(t('dTplNew'))}</button></div>
        <p class="muted w-note">${esc(t('dTplNote'))}</p>
        ${ts.length ? `<ul class="w-list" id="d-tpls">${ts.map((x) => `<li class="w-row"><span><b>${esc(x.name)}</b> <span class="k-kind">${esc(t('dKind_' + x.kind))}</span></span><small class="muted">${esc(x.fmt.font)} ${num(x.fmt.size)}</small>
          <button type="button" class="btn-secondary" data-tpl-use="${esc(x.id)}">${esc(t('dTplUse'))}</button><button type="button" class="btn-secondary" data-tpl-edit="${esc(x.id)}">${esc(t('wEdit'))}</button></li>`).join('')}</ul>` : ''}</section>
      ${this.c.recorder && this.c.recorderOn && this.c.recorderOn() ? '<section class="w-sec" id="rec-sec"></section>' : ''}`;
  }
  _editorHtml(d) {
    const opts = (list, cur, pre) => list.map((k) => `<option value="${k}"${k === cur ? ' selected' : ''}>${esc(t(pre + k))}</option>`).join('');
    return `<div class="d-top"><input type="text" id="d-name" maxlength="300" value="${esc(d.title)}" placeholder="${esc(t('dTitlePh'))}" aria-label="${esc(t('dTitlePh'))}">
        <select id="d-kind" aria-label="${esc(t('dKindLabel'))}">${opts(C.KINDS, d.kind, 'dKind_')}</select>
        <select id="d-status" aria-label="${esc(t('wStatus'))}">${opts(C.D_STATUS, d.status, 'dSt_')}</select></div>
      <p class="muted w-note">${esc(t('dStatusNote'))}${d.source ? ' ' + esc(t('dCopyNote', { name: d.source.name })) : ''}</p>
      <div class="k-warn d-aiwarn" id="d-aiwarn"${d.ai ? '' : ' hidden'}>${esc(t('dAiWarn'))} <button type="button" class="link-btn" id="d-checked">${esc(t('dMarkChecked'))}</button></div>
      <div class="w-bar d-tools"><button type="button" class="btn-secondary" id="d-check">${esc(t('dCheck'))}</button>
        <button type="button" class="btn-secondary" id="d-tr">${esc(t('dTranslate'))}</button>
        <button type="button" class="btn-secondary" id="d-changes">${esc(t('dChanges'))}</button>
        <button type="button" class="btn-secondary" id="d-cons">${esc(t('dConsistency'))}</button>
        <button type="button" class="btn-secondary" id="d-names">${esc(t('dNames'))}</button>${SP.supported() ? `
        <button type="button" class="btn-secondary" id="d-speak">${esc(t('kSpeak'))}</button>` : ''}
        <button type="button" class="btn-secondary" id="d-more">${esc(t('dMore'))}</button>
        <span class="w-grow"></span><button type="button" class="btn-primary" id="d-export">${esc(t('dExport'))}</button></div>
      <div class="d-cols${this.panel ? ' has-panel' : ''}"><div class="d-col"><textarea id="d-text" spellcheck="false" lang="km" placeholder="${esc(t('dTextPh'))}">${esc(d.text)}</textarea>
          <p class="muted d-foot" id="d-foot"></p></div>
        <aside class="d-panel" id="d-panel"${this.panel ? '' : ' hidden'}></aside></div>`;
  }
  _afterEditor(d) { this._foot(d); if (this.panel) this._renderPanel(); }
  _foot(d) {
    const ph = C.placeholders(d.text), el = $('d-foot'); if (!el) return;
    el.innerHTML = `${esc(t('dChars', { n: num(d.text.length) }))} · <span id="d-saved">${esc(t('dSaved'))}</span>${ph.length ? ` · <b class="d-ph" id="d-ph">${esc(t('dPlaceholders', { n: num(ph.length) }))}</b> ${esc(ph.slice(0, 4).join(' '))}` : ''}`;
  }
  /** Typing is saved a moment after it stops, and at once when leaving the editor. */
  _typed() {
    const d = this.draft(); if (!d) return;
    d.text = $('d-text').value.slice(0, C.TEXT_MAX); d.title = $('d-name').value.trim(); d.updatedAt = Date.now();
    if ($('d-saved')) $('d-saved').textContent = '…';
    clearTimeout(this._timer);
    this._timer = setTimeout(() => { this._timer = 0; this.save().then(() => this._foot(d)); }, 700);
  }
  _flush() { if (this._timer) { clearTimeout(this._timer); this._timer = 0; this.save(); } }
  _setText(d, text, why, ai) {
    const v = C.withVersion(d, why);
    Object.assign(d, { versions: v.versions, text: text.slice(0, C.TEXT_MAX), ai: d.ai || !!ai, updatedAt: Date.now() });
    if (d.base == null) d.base = v.versions.length ? v.versions[0].text : '';
  }

  // ------------------------------------------------------------------ AI requests
  async _ai(body, d, text) {
    const ids = d && d.source && this.c.library.all.some((x) => x.id === d.source.doc) ? [d.source.doc] : [];
    this.c.busy(true, text || t('dWorking'));
    try { return await this.c.withAiDocs(ids, () => this.c.postJson('api/write.php', body)); }
    catch (e) { if (!(e && e.code === 'not_allowed')) this.c.toast(this.c.errText(e && e.code), 7000); return null; }
    finally { this.c.busy(false); }
  }
  _tooLong(text) { if (text.length <= AI_MAX) return false; this.c.dialog({ title: t('dTooLongTitle'), html: `<p>${esc(t('dTooLong', { n: num(text.length), max: num(AI_MAX) }))}</p>`, cancel: null }); return true; }

  async newDraft(seed = {}) {
    const d = await this.putDraft({ id: C.newId('d'), title: '', text: '', ...seed });
    this.id = d.id; this.panel = null; if (!this.isOpen) await this.open({ draft: d.id }); else this.render();
    return d;
  }
  /** First draft by the AI: the author's instructions, optionally an approved template and the facts to use. */
  async aiDraft() {
    const r = await this.c.dialog({ title: t('dAiDraft'), ok: t('dAiDraftGo'), html: `<div class="w-form"><p class="muted">${esc(t('dAiDraftNote'))}</p>
      <label>${esc(t('dKindLabel'))}<select id="da-kind">${C.KINDS.map((k) => `<option value="${k}">${esc(t('dKind_' + k))}</option>`).join('')}</select></label>
      <label>${esc(t('dTemplate'))}<select id="da-tpl"><option value="">${esc(t('dNoTemplate'))}</option>${this.templates.map((x) => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('')}</select></label>
      <label>${esc(t('dInstructions'))}<textarea id="da-ins" rows="4" maxlength="3000" placeholder="${esc(t('dInstructionsPh'))}"></textarea></label>
      <label>${esc(t('dFacts'))}<textarea id="da-facts" rows="4" maxlength="4000" placeholder="${esc(t('dFactsPh'))}"></textarea></label></div>` });
    if (!r.ok) return;
    const ins = $('da-ins').value.trim(), facts = $('da-facts').value.trim(), kind = $('da-kind').value, tpl = this.templates.find((x) => x.id === $('da-tpl').value) || null;
    if (!ins) { this.c.toast(t('dNeedInstructions'), 5000); return; }
    const data = await this._ai({ op: 'draft', kind, instructions: ins, facts, template: tpl ? tpl.text.slice(0, 8000) : '' }, tpl ? { source: tpl.source } : null);
    if (!data || !data.body) return;
    const d = await this.newDraft({ title: data.title || '', text: data.body, kind, template: tpl ? tpl.id : '', fmt: tpl ? tpl.fmt : undefined, ai: true, base: data.body });
    if (data.missing && data.missing.length) this.c.toast(t('dMissing', { n: num(data.missing.length) }), 7000);
    return d;
  }
  async check() {
    const d = this.draft(); if (!d) return;
    this._flush();
    if (!d.text.trim()) return this.c.toast(t('dNothing'), 4000);
    if (this._tooLong(d.text)) return;
    const focus = await this.c.actionSheet(t('dCheck'), [['both', t('dFocus_both')], ['spelling', t('dFocus_spelling')], ['formal', t('dFocus_formal')]], t('dCheckNote'));
    if (!focus) return;
    const data = await this._ai({ op: 'review', focus, text: d.text }, d, t('dChecking'));
    if (!data) return;
    const list = C.prepSuggestions(d.text, data.suggestions);
    this.panel = { kind: 'review', list, on: new Set(), notes: data.notes || [], text: d.text };
    this.render();
  }
  async translate() {
    const d = this.draft(); if (!d) return;
    this._flush();
    if (!d.text.trim()) return this.c.toast(t('dNothing'), 4000);
    if (this._tooLong(d.text)) return;
    const to = await this.c.actionSheet(t('dTranslate'), C.LANGS.map((l) => [l, t('dLang_' + l)]), t('dTranslateNote'));
    if (!to) return;
    const data = await this._ai({ op: 'translate', to, text: d.text }, d, t('dTranslating'));
    if (!data || !data.translation) return;
    d.tr = { lang: to, text: data.translation, at: Date.now(), uncertain: data.uncertain || [] };
    await this.putDraft(d);
    this.panel = { kind: 'tr' }; this.render();
  }
  /** Compare the draft with one library document for inconsistent dates, figures, names, terms. */
  async consistency() {
    const d = this.draft(); if (!d) return;
    this._flush();
    if (!d.text.trim()) return this.c.toast(t('dNothing'), 4000);
    const lib = this.c.library, docs = lib.all.filter((x) => !x.binnedAt && (this.c.aiPerm ? this.c.aiPerm(x) : 'yes') !== 'never');
    if (!docs.length) return this.c.toast(t('dNoDocs'), 5000);
    const pr = this.c.dialog({ title: t('dConsistency'), ok: t('dConsGo'), html: `<div class="w-form"><p class="muted">${esc(t('dConsNote'))}</p>
      <input type="search" id="dc-q" placeholder="${esc(t('libSearch'))}"><ul class="w-pick" id="dc-list">${docs.slice(0, 400).map((x) => `<li><label class="k-check"><input type="radio" name="dc" value="${esc(x.id)}"> <span>${esc(x.title || x.name || '?')}</span></label></li>`).join('')}</ul></div>` });
    const qEl = $('dc-q'); if (qEl) qEl.oninput = () => { const q = qEl.value.trim().toLowerCase(); document.querySelectorAll('#dc-list li').forEach((li) => { li.hidden = !!q && !li.textContent.toLowerCase().includes(q); }); };
    const r = await pr;
    const id = (document.querySelector('#dc-list input:checked') || {}).value;
    if (!r.ok || !id) return;
    const rec = await lib.ensureText(id), other = docs.find((x) => x.id === id);
    if (!rec || !rec.t || rec.source === 'none') return this.c.toast(t('wSugNoText'), 6000);
    this.c.busy(true, t('dWorking'));
    let data = null;
    try { data = await this.c.withAiDocs([id, ...(d.source ? [d.source.doc] : [])].filter((x) => lib.all.some((y) => y.id === x)), () => this.c.postJson('api/write.php', { op: 'consistency', a: d.text.slice(0, 10000), b: rec.t.slice(0, 10000) })); }
    catch (e) { if (!(e && e.code === 'not_allowed')) this.c.toast(this.c.errText(e && e.code), 7000); }
    this.c.busy(false);
    if (!data) return;
    const issues = (data.issues || []).map((i) => ({ ...i, okA: verifyQuote(i.a, d.text), okB: verifyQuote(i.b, rec.t) }));
    this.panel = { kind: 'cons', issues, name: other.title || other.name || '?', cut: d.text.length > 10000 || rec.t.length > 10000 };
    this.render();
  }

  /** v2.7: draft minutes from a meeting record (typed notes or a transcript). Every item shows the words it rests on. */
  async minutes() {
    const r = await this.c.dialog({ title: t('dMinutes'), ok: t('dMinutesGo'), html: `<div class="w-form"><p class="muted">${esc(t('dMinutesNote'))}</p>
      <label>${esc(t('dMinInfo'))}<input type="text" id="dm-info" maxlength="300" placeholder="${esc(t('dMinInfoPh'))}"></label>
      <label>${esc(t('dMinRecord'))}<textarea id="dm-rec" rows="9" maxlength="14000" placeholder="${esc(t('dMinRecordPh'))}"></textarea></label></div>` });
    if (!r.ok) return;
    const record = $('dm-rec').value.trim(), info = $('dm-info').value.trim();
    if (record.length < 20) return this.c.toast(t('dMinTooShort'), 5000);
    const data = await this._ai({ op: 'minutes', record, info }, null, t('dWorking'));
    if (!data) return;
    const q = (list) => (list || []).map((x) => ({ ...x, ok: verifyQuote(x.quote, record) }));
    const dec = q(data.decisions), pro = q(data.proposals), res = q(data.responsibilities);
    const row = (grp, i, x, text) => `<li class="${x.ok ? '' : 'bad'}"><label class="k-check"><input type="checkbox" data-g="${grp}" value="${i}"${x.ok ? ' checked' : ''}> <span>${esc(text)}</span></label>
      <p class="k-quote${x.ok ? '' : ' bad'}">«${esc(x.quote)}» <span class="k-ver">${esc(t(x.ok ? 'kQuoteOk' : 'kQuoteBad'))}</span></p></li>`;
    const sec = (title, rows) => (rows.length ? `<h4>${esc(title)} (${num(rows.length)})</h4><ul class="w-pick w-sug">${rows.join('')}</ul>` : '');
    const r2 = await this.c.dialog({ title: t('dMinReview'), ok: t('dMinMake'), html: `<div id="dm-review"><p class="muted">${esc(t('dMinReviewNote'))}</p>
      ${sec(t('wDecisions'), dec.map((x, i) => row('dec', i, x, x.text)))}
      ${sec(t('dMinProposals'), pro.map((x, i) => row('pro', i, x, x.text)))}
      ${sec(t('dMinResp'), res.map((x, i) => row('res', i, x, `${x.who ? x.who + ' — ' : ''}${x.what}${x.due ? ' (' + x.due + ')' : ''}`)))}
      ${!dec.length && !pro.length && !res.length ? `<p>${esc(t('dMinNothing'))}</p>` : ''}
      ${res.length ? `<label class="k-check"><input type="checkbox" id="dm-tasks"> <span>${esc(t('dMinTasks'))}</span></label>` : ''}
      ${res.some((x) => /^\d{4}-\d{2}-\d{2}$/.test(x.due || '')) && this.c.addDeadline ? `<label class="k-check"><input type="checkbox" id="dm-cal"> <span>${esc(t('dMinCal'))}</span></label>` : ''}</div>` });
    if (!r2.ok) return;
    const ticked = (g, list) => [...document.querySelectorAll(`#dm-review input[data-g="${g}"]:checked`)].map((x) => list[+x.value]);
    const D = ticked('dec', dec), P = ticked('pro', pro), R = ticked('res', res), asTasks = !!($('dm-tasks') && $('dm-tasks').checked), toCal = !!($('dm-cal') && $('dm-cal').checked);
    const L = (title, items) => (items.length ? [`${title}៖`, ...items.map((x, i) => `${num(i + 1)}. ${x}`), ''] : []);
    const text = [t('dMinHead'), info, '', ...L(t('dMinTopics'), (data.topics || []).map((x) => `${x.title} — ${x.summary}`)), ...L(t('wDecisions'), D.map((x) => x.text)), ...L(t('dMinProposals'), P.map((x) => x.text)),
      ...L(t('dMinResp'), R.map((x) => `${x.who ? x.who + ' — ' : ''}${x.what}${x.due ? ' (' + x.due + ')' : ''}`)), ...L(t('dMinQuestions'), data.questions || [])].join('\n').trim();
    if (asTasks && this.c.addTask) for (const x of R) await this.c.addTask({ title: `${x.who ? x.who + ' — ' : ''}${x.what}`, due: x.due || '', src: { quote: x.quote } });
    // v3.1: stated deadlines become calendar entries (category "deadline", with the words they rest on); already there → skipped
    if (toCal) { let n = 0; for (const x of R) if (/^\d{4}-\d{2}-\d{2}$/.test(x.due || '') && this.c.addDeadline({ title: `${x.who ? x.who + ' — ' : ''}${x.what}`, date: x.due, quote: x.quote, info })) n++; if (n) this.c.toast(t('dMinCalDone', { n: num(n) }), 5000); }
    return this.newDraft({ title: info || t('dMinHead'), text, kind: 'minutes', ai: true, base: text, record });
  }

  // ------------------------------------------------------------------ side panel: suggestions, translation, changes, consistency
  _renderPanel() {
    const el = $('d-panel'), p = this.panel, d = this.draft(); if (!el || !p || !d) return;
    const close = `<button type="button" class="btn-secondary d-pclose" id="d-pclose">${esc(t('wClose'))}</button>`;
    if (p.kind === 'review') {
      const good = p.list.filter((s) => s.ok).length;
      el.innerHTML = `<div class="w-bar"><h3 class="w-grow">${esc(t('dSugTitle'))} (${num(p.list.length)})</h3>${close}</div>
        <p class="muted">${esc(p.list.length ? t('dSugNote') : t('dSugNone'))}</p>
        ${p.notes.length ? `<div class="k-warn" id="d-notes"><b>${esc(t('dFactNotes'))}</b><ul>${p.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul></div>` : ''}
        <ul class="d-sugs" id="d-sugs">${p.list.map((s, i) => `<li class="${s.ok ? (p.on.has(i) ? 'on' : '') : 'bad'}" data-i="${i}"><span class="k-kind">${esc(t('dSk_' + s.kind))}</span>
          <p class="d-change"><del>${esc(s.from)}</del> → <ins>${esc(s.to)}</ins></p>${s.why ? `<small class="muted">${esc(s.why)}</small>` : ''}
          ${s.ok ? `<div class="seg d-acc"><button type="button" data-acc="${i}"${p.on.has(i) ? ' class="on"' : ''}>${esc(t('dAccept'))}</button><button type="button" data-rej="${i}"${p.on.has(i) ? '' : ' class="on"'}>${esc(t('dReject'))}</button></div>` : `<small class="k-ver bad">${esc(t('dSugNotFound'))}</small>`}</li>`).join('')}</ul>
        ${good ? `<div class="w-bar"><button type="button" class="btn-secondary" id="d-acc-all">${esc(t('dAcceptAll'))}</button><span class="w-grow"></span><button type="button" class="btn-primary" id="d-apply"${p.on.size ? '' : ' disabled'}>${esc(t('dApply', { n: num(p.on.size) }))}</button></div>` : ''}`;
    } else if (p.kind === 'tr' && d.tr) {
      el.innerHTML = `<div class="w-bar"><h3 class="w-grow">${esc(t('dLang_' + d.tr.lang))}</h3>${close}</div><p class="muted">${esc(t('dTrNote'))}</p>
        <textarea id="d-trtext" readonly lang="${esc(d.tr.lang)}">${esc(d.tr.text)}</textarea>
        ${d.tr.uncertain.length ? `<div class="k-warn" id="d-unc"><b>${esc(t('dUncertain'))}</b><ul>${d.tr.uncertain.map((u) => `<li><b>${esc(u.term)}</b>${u.note ? ' — ' + esc(u.note) : ''}</li>`).join('')}</ul></div>` : ''}
        <div class="w-bar"><button type="button" class="btn-secondary" id="d-tr-draft">${esc(t('dTrAsDraft'))}</button></div>`;
    } else if (p.kind === 'changes') {
      const base = d.base == null ? d.text : d.base, df = C.diff(base, d.text), st = C.diffStats(df);
      el.innerHTML = `<div class="w-bar"><h3 class="w-grow">${esc(t('dChanges'))}</h3>${close}</div>
        <p class="muted">${esc(st.added || st.removed ? t('dChangesNote', { a: num(st.added), r: num(st.removed) }) : t('dNoChanges'))}</p>
        <div class="d-diff" id="d-diff" lang="km">${df.map((x) => (x.t === 'eq' ? esc(x.s) : `<${x.t}>${esc(x.s)}</${x.t}>`)).join('')}</div>
        ${d.versions.length ? `<h4>${esc(t('dVersions'))}</h4><ul class="w-list" id="d-vers">${[...d.versions].reverse().map((v, i) => `<li class="w-row"><span>${esc(when(v.at))} <span class="k-kind">${esc(t('dWhy_' + (['ai', 'review', 'restore', 'edit'].includes(v.why) ? v.why : 'edit')))}</span></span><small class="muted">${esc(t('dChars', { n: num(v.text.length) }))}</small><button type="button" class="btn-secondary" data-restore="${d.versions.length - 1 - i}">${esc(t('dRestore'))}</button></li>`).join('')}</ul>` : ''}`;
    } else if (p.kind === 'cons') {
      el.innerHTML = `<div class="w-bar"><h3 class="w-grow">${esc(t('dConsistency'))}</h3>${close}</div>
        <p class="muted">${esc(t('dConsWith', { name: p.name }))} ${esc(p.issues.length ? t('dConsFound') : t('dConsNone'))}${p.cut ? ' ' + esc(t('dConsCut')) : ''}</p>
        <ul class="d-sugs" id="d-cons-list">${p.issues.map((i) => `<li class="${i.okA && i.okB ? '' : 'bad'}"><span class="k-kind">${esc(t('dCk_' + i.kind))}</span> ${esc(i.note)}
          <p class="k-quote${i.okA ? '' : ' bad'}">${esc(t('dThisDraft'))}៖ «${esc(i.a)}» <span class="k-ver">${esc(t(i.okA ? 'kQuoteOk' : 'kQuoteBad'))}</span></p>
          <p class="k-quote${i.okB ? '' : ' bad'}">${esc(p.name)}៖ «${esc(i.b)}» <span class="k-ver">${esc(t(i.okB ? 'kQuoteOk' : 'kQuoteBad'))}</span></p></li>`).join('')}</ul>`;
    } else if (p.kind === 'names') {
      el.innerHTML = `<div class="w-bar"><h3 class="w-grow">${esc(t('dNames'))}</h3>${close}</div>
        <p class="muted">${esc(p.issues.length ? t('dNamesFound', { n: num(p.issues.length) }) : t('dNamesNone', { n: num(this.w.register.length) }))} ${esc(t('dNamesNote'))}</p>
        <ul class="d-sugs" id="d-names-list">${p.issues.map((x, i) => `<li data-i="${i}"><span class="k-kind">${esc(t('dNk_' + x.kind))}</span>
          <p class="d-change"><del>${esc(x.found)}</del> → <ins>${esc(x.expect)}</ins></p>${x.kind === 'title' ? `<small class="muted">${esc(x.name)}</small>` : ''}
          <div class="w-bar"><button type="button" class="btn-secondary" data-fix="${i}">${esc(t('dNamesUse'))}</button></div></li>`).join('')}</ul>`;
    } else { el.hidden = true; }
  }

  // ------------------------------------------------------------------ v3.1 names and titles register (on the device, no AI)
  async editRegister() {
    if (!this.loaded) return;
    for (;;) {
      const r = await this.c.dialog({ title: t('dReg'), ok: t('save'), html: `<div class="w-form"><p class="muted">${esc(t('dRegNote'))}</p>
        <textarea id="dr-text" rows="12" spellcheck="false" placeholder="${esc(t('dRegPh'))}">${esc(this._regDraft != null ? this._regDraft : C.registerText(this.w.register))}</textarea></div>` });
      this._regDraft = null;
      if (!r.ok) return;
      const text = $('dr-text').value, { entries, bad } = C.parseRegister(text);
      if (bad.length) {
        const r2 = await this.c.dialog({ title: t('dReg'), ok: t('dRegSaveAnyway'), cancel: t('dRegFix'), html: `<p class="warn-line">${esc(t('dRegBad', { lines: bad.map(num).join(', ') }))}</p>` });
        if (!r2.ok) { this._regDraft = text; continue; }
      }
      this.w.register = entries; await this.save();
      this.c.toast(t('dRegSaved', { n: num(entries.length) }), 4000);
      if (this.isOpen && !this.id) this.render();
      return;
    }
  }
  checkNames() {
    const d = this.draft(); if (!d) return;
    this._typed(); this._flush();
    if (!this.w.register.length) return this.c.toast(t('dRegEmpty'), 7000);
    this.panel = { kind: 'names', text: d.text, issues: C.checkRegister(d.text, this.w.register) };
    this.render();
  }
  async fixName(i) {
    const d = this.draft(), p = this.panel, x = p && p.issues[i]; if (!d || !x) return;
    if ($('d-text').value !== p.text || d.text.slice(x.at, x.at + x.found.length) !== x.found) { this.c.toast(t('dTextChanged'), 7000); return this.checkNames(); }
    this._setText(d, d.text.slice(0, x.at) + x.expect + d.text.slice(x.at + x.found.length), 'edit'); await this.putDraft(d);
    this.panel = { kind: 'names', text: d.text, issues: C.checkRegister(d.text, this.w.register) };
    this.render();
  }

  // ------------------------------------------------------------------ templates, format, export
  async editTemplate(id) {
    const x = this.templates.find((y) => y.id === id) || C.normTemplate({ name: '' });
    const isNew = !this.templates.some((y) => y.id === x.id), f = x.fmt;
    const pr = this.c.dialog({ title: t(isNew ? 'dTplNew' : 'dTplEdit'), ok: t('save'), html: `<div class="w-form"><p class="muted">${esc(t('dTplFormNote'))}</p>
      <label>${esc(t('wName'))}<input type="text" id="dt-name" maxlength="200" value="${esc(isNew ? '' : x.name)}"></label>
      <label>${esc(t('dKindLabel'))}<select id="dt-kind">${C.KINDS.map((k) => `<option value="${k}"${k === x.kind ? ' selected' : ''}>${esc(t('dKind_' + k))}</option>`).join('')}</select></label>
      <label>${esc(t('dTplText'))}<textarea id="dt-text" rows="8" maxlength="${C.TEXT_MAX}">${esc(x.text)}</textarea></label>
      <button type="button" class="btn-secondary" id="dt-from">${esc(t('dTplFromDoc'))}</button>
      ${this._fmtFields(f)}
      ${isNew ? '' : `<button type="button" class="btn-danger" id="dt-del">${esc(t('wDelete'))}</button>`}</div>` });
    let del = false;
    const from = $('dt-from'); if (from) from.onclick = async () => { const s = await this._pickDocText(); if (s) { $('dt-text').value = s.text.slice(0, C.TEXT_MAX); if (!$('dt-name').value) $('dt-name').value = s.name; from.dataset.doc = s.id; from.dataset.name = s.name; } };
    const dl = $('dt-del'); if (dl) dl.onclick = () => { del = true; $('dialog-cancel').click(); };
    const r = await pr;
    if (del) { this.w.templates = this.w.templates.filter((y) => y.id !== x.id); await this.save(); return this.render(); }
    if (!r.ok) return;
    const name = $('dt-name').value.trim(); if (!name) return this.c.toast(t('dNeedName'), 4000);
    const src = $('dt-from') && $('dt-from').dataset.doc ? { doc: $('dt-from').dataset.doc, name: $('dt-from').dataset.name } : x.source;
    await this.putTemplate({ ...x, name, kind: $('dt-kind').value, text: $('dt-text').value, fmt: this._readFmt(), source: src });
    this.render();
  }
  _fmtFields(f) {
    this._logo = f.logo || null;
    if (!this._logoBound) { this._logoBound = true; document.addEventListener('change', (e) => { if (e.target && e.target.id === 'df-logo') this._takeLogo(e.target.files[0]); }); }
    return `<fieldset class="d-fmt"><legend>${esc(t('dFormat'))}</legend><p class="muted">${esc(t('dFormatNote'))}</p>
      <label>${esc(t('dFont'))}<input type="text" id="df-font" maxlength="80" value="${esc(f.font)}" list="df-fonts"><datalist id="df-fonts">${['Khmer OS Siemreap', 'Khmer OS Battambang', 'Khmer OS Muol Light', 'Khmer OS Content', 'Khmer MEF1', 'Khmer MEF2', 'Noto Sans Khmer', 'Times New Roman'].map((n) => `<option value="${n}">`).join('')}</datalist></label>
      <label>${esc(t('dSize'))}<input type="number" id="df-size" min="8" max="28" step="0.5" value="${f.size}"></label>
      <label>${esc(t('dLine'))}<input type="number" id="df-line" min="1" max="3" step="0.05" value="${f.line}"></label>
      <label>${esc(t('dMargin'))}<input type="number" id="df-margin" min="1" max="5" step="0.1" value="${f.margin}"></label>
      <label>${esc(t('dAlign'))}<select id="df-align">${['both', 'left', 'center'].map((a) => `<option value="${a}"${a === f.align ? ' selected' : ''}>${esc(t('dAlign_' + a))}</option>`).join('')}</select></label>
      <label>${esc(t('dCenterTop'))}<input type="number" id="df-top" min="0" max="12" step="1" value="${f.centerTop}"></label>
      <label class="k-check"><input type="checkbox" id="df-indent"${f.indent ? ' checked' : ''}> <span>${esc(t('dIndent'))}</span></label>
      <label>${esc(t('dHeader'))}<input type="text" id="df-header" maxlength="300" value="${esc(f.header || '')}"></label>
      <label>${esc(t('dFooter'))}<input type="text" id="df-footer" maxlength="300" value="${esc(f.footer || '')}"></label>
      <label>${esc(t('dPageNum'))}<select id="df-pnum">${['none', 'center', 'right'].map((a) => `<option value="${a}"${a === f.pageNum ? ' selected' : ''}>${esc(t('dPageNum_' + a))}</option>`).join('')}</select></label>
      <label>${esc(t('dLogo'))}<input type="file" id="df-logo" accept="image/png,image/jpeg"><small class="muted" id="df-logo-msg">${esc(f.logo ? t('dLogoSet', { w: f.logo.w, h: f.logo.h }) : t('dLogoNone'))}</small></label>
      ${f.logo ? `<label class="k-check"><input type="checkbox" id="df-logo-rm"> <span>${esc(t('dLogoRemove'))}</span></label>` : ''}</fieldset>`;
  }
  /** v3.1: a logo for the top of every page of the Word file (PNG / JPEG, ≤ 200 KB), kept with the draft or template. */
  async _takeLogo(file) {
    const msg = $('df-logo-msg');
    if (!file) return;
    if (file.size > 200 * 1024) { if (msg) msg.textContent = t('dLogoBig'); return; }
    const u = new Uint8Array(await file.arrayBuffer()), sz = C.imageSize(u);
    if (!sz || !sz.w || !sz.h) { if (msg) msg.textContent = t('dLogoBad'); return; }
    let bin = ''; for (let i = 0; i < u.length; i += 8192) bin += String.fromCharCode(...u.subarray(i, i + 8192));
    this._logo = { ...sz, b64: btoa(bin) };
    if (msg) msg.textContent = t('dLogoSet', { w: sz.w, h: sz.h });
  }
  _readFmt() {
    const logo = $('df-logo-rm') && $('df-logo-rm').checked ? null : this._logo || null;
    return C.normFmt({ font: $('df-font').value, size: +$('df-size').value, line: +$('df-line').value, margin: +$('df-margin').value, align: $('df-align').value, centerTop: +$('df-top').value, indent: $('df-indent').checked,
      header: $('df-header') ? $('df-header').value : '', footer: $('df-footer') ? $('df-footer').value : '', pageNum: $('df-pnum') ? $('df-pnum').value : 'none', logo });
  }
  /** Choose a library document and take a copy of its text (the document itself is not changed). */
  async _pickDocText() {
    const lib = this.c.library, docs = lib.all.filter((x) => !x.binnedAt);
    const key = await this.c.actionSheet(t('dPickDoc'), docs.slice(0, 60).map((x) => [x.id, x.title || x.name || '?']), t('dPickDocNote'));
    if (!key) return null;
    const rec = await lib.ensureText(key), d = docs.find((x) => x.id === key);
    if (!rec || !rec.t || rec.source === 'none') { this.c.toast(t('wSugNoText'), 6000); return null; }
    return { id: key, name: d.title || d.name || '?', text: rec.t };
  }
  /** A draft that starts as a copy of a library document's text. */
  async fromDocument(docId) {
    if (!this.loaded) await this.load();
    const lib = this.c.library, m = lib.all.find((x) => x.id === docId); if (!m) return;
    const rec = await lib.ensureText(docId);
    if (!rec || !rec.t || rec.source === 'none') return this.c.toast(t('wSugNoText'), 6000);
    const name = m.title || m.name || '?';
    return this.newDraft({ title: t('dCopyOf', { name }), text: rec.t.slice(0, C.TEXT_MAX), base: rec.t.slice(0, C.TEXT_MAX), source: { doc: docId, name } });
  }
  async format() {
    const d = this.draft(); if (!d) return;
    const r = await this.c.dialog({ title: t('dFormat'), ok: t('save'), html: `<div class="w-form">${this._fmtFields(d.fmt)}</div>` });
    if (!r.ok) return;
    d.fmt = this._readFmt(); await this.putDraft(d);
  }
  async exportDraft() {
    const d = this.draft(); if (!d) return;
    this._flush();
    const ph = C.placeholders(d.text);
    const k = await this.c.actionSheet(t('dExport'), [['docx', t('dExDocx')], ['lib', t('dExLib')], ['print', t('dExPrint')], ['txt', t('dExTxt')]],
      `${ph.length ? t('dExPlaceholders', { n: num(ph.length) }) + ' ' : ''}${d.ai ? t('dExAi') + ' ' : ''}${t('dExNote')}`);
    if (!k) return;
    const title = d.title || t('dUntitled');
    if (k === 'txt') return saveFile(new Blob(['﻿' + d.text], { type: 'text/plain;charset=utf-8' }), C.fileName(title, 'txt'));
    if (k === 'print') return this._print(d);
    const blob = new Blob([C.docx(d.text, d.fmt, title)], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
    if (k === 'docx') return saveFile(blob, C.fileName(title, 'docx'));
    if (k === 'lib' && this.c.importFiles) { this.c.importFiles([new File([blob], C.fileName(title, 'docx'), { type: blob.type })]); this.c.toast(t('dExLibDone'), 5000); }
  }
  /** Printing (or "Save as PDF" in the print dialog): the text laid out with the draft's format on A4. */
  _print(d) {
    const f = d.fmt; let el = $('print-area');
    if (!el) { el = document.createElement('div'); el.id = 'print-area'; document.body.appendChild(el); }
    el.style.cssText = `font-family:'${f.font.replace(/'/g, '')}','Noto Sans Khmer',serif;font-size:${f.size}pt;line-height:${f.line * 1.25};padding:0`;
    el.innerHTML = d.text.split('\n').map((line, i) => `<p style="margin:0 0 4pt;text-align:${i < f.centerTop ? 'center' : f.align === 'both' ? 'justify' : f.align};${i >= f.centerTop && f.indent && f.align !== 'center' ? 'text-indent:1.25cm' : ''}">${esc(line) || '&nbsp;'}</p>`).join('');
    let st = $('print-style'); if (!st) { st = document.createElement('style'); st.id = 'print-style'; document.head.appendChild(st); }
    // v3.1: header text, footer and page numbers in the page margins (repeated on every page where the browser supports
    // page-margin boxes: Chromium-based browsers; Safari prints the text without them). The logo is printed at the top of
    // the first page.
    const cssStr = (x) => '"' + String(x).replace(/[\\"]/g, (c) => '\\' + c).replace(/[\r\n]+/g, ' ') + '"';
    const box = (where, content) => `@${where}{content:${content};font-family:'Noto Sans Khmer',sans-serif;font-size:9pt;color:#333}`;
    const pn = f.pageNum === 'center' ? 'bottom-center' : f.pageNum === 'right' ? 'bottom-right' : '';
    const boxes = (f.header ? box('top-center', cssStr(f.header)) : '') + (f.footer ? box(pn === 'bottom-center' ? 'bottom-left' : 'bottom-center', cssStr(f.footer)) : '') + (pn ? box(pn, 'counter(page)') : '');
    if (f.logo) el.insertAdjacentHTML('afterbegin', `<p style="margin:0 0 8pt;text-align:center"><img alt="" src="data:image/${f.logo.type};base64,${f.logo.b64}" style="max-height:2.2cm;max-width:6cm"></p>`);
    st.textContent = `@page{size:A4;margin:${f.margin}cm;${boxes}}`;
    document.body.classList.add('printing-draft');
    const done = () => { document.body.classList.remove('printing-draft'); el.innerHTML = ''; window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    try { window.print(); } catch (_) { done(); this.c.toast(t('dPrintFail'), 6000); }
  }

  // ------------------------------------------------------------------ events
  _bind() {
    const root = $('dview'); if (!root) return;
    root.addEventListener('input', (e) => { if (e.target.id === 'd-text' || e.target.id === 'd-name') this._typed(); });
    root.addEventListener('change', async (e) => {
      const d = this.draft(); if (!d) return;
      if (e.target.id === 'd-status') { d.status = e.target.value; await this.putDraft(d); }
      if (e.target.id === 'd-kind') { d.kind = e.target.value; await this.putDraft(d); }
    });
    root.addEventListener('click', async (e) => {
      const b = e.target.closest('button'); if (!b) return;
      const d = this.draft(), p = this.panel;
      if (b.id === 'd-back') { if (this.id) { this._flush(); this.id = null; this.panel = null; return this.render(); } this.close(); return this.c.back && this.c.back(); }
      if (b.id === 'd-new') return this.newDraft();
      if (b.id === 'd-ai') return this.aiDraft();
      if (b.id === 'd-minutes') return this.minutes();
      if (b.id === 'd-reg') return this.editRegister();
      if (b.id === 'd-tpl-new') return this.editTemplate(null);
      if (b.dataset.tplEdit) return this.editTemplate(b.dataset.tplEdit);
      if (b.dataset.tplUse) { const x = this.templates.find((y) => y.id === b.dataset.tplUse); if (x) return this.newDraft({ title: '', text: x.text, base: x.text, kind: x.kind, template: x.id, fmt: x.fmt }); }
      if (b.dataset.draft) { this.id = b.dataset.draft; this.panel = null; return this.render(); }
      if (!d) return;
      if (b.id === 'd-check') return this.check();
      if (b.id === 'd-speak') { this._flush(); const d = this.draft(); const r = SP.speak(d ? d.text : '', { id: 'd', onState: (st) => { b.textContent = t(st === 'playing' || st === 'paused' ? 'speakStop' : 'kSpeak'); } }); if (r === 'no-voice') this.c.toast(t('speakNoVoice'), 7000); return; }
      if (b.id === 'd-tr') { if (d.tr && !(p && p.kind === 'tr')) { const k = await this.c.actionSheet(t('dTranslate'), [['show', t('dTrShow', { lang: t('dLang_' + d.tr.lang) })], ['new', t('dTrNew')]]); if (k === 'show') { this.panel = { kind: 'tr' }; return this.render(); } if (!k) return; } return this.translate(); }
      if (b.id === 'd-changes') { this._flush(); this.panel = { kind: 'changes' }; return this.render(); }
      if (b.id === 'd-cons') return this.consistency();
      if (b.id === 'd-names') return this.checkNames();
      if (p && p.kind === 'names' && b.dataset.fix != null) return this.fixName(+b.dataset.fix);
      if (b.id === 'd-export') return this.exportDraft();
      if (b.id === 'd-checked') { d.ai = false; await this.putDraft(d); $('d-aiwarn').hidden = true; return; }
      if (b.id === 'd-pclose') { this.panel = null; return this.render(); }
      if (b.id === 'd-more') {
        const k = await this.c.actionSheet(d.title || t('dUntitled'), [['format', t('dFormat')], ['tpl', t('dSaveAsTpl')], ['base', t('dSetBase')], ['del', t('wDelete'), 'danger']]);
        if (k === 'format') return this.format();
        if (k === 'tpl') { await this.putTemplate({ name: d.title || t('dUntitled'), kind: d.kind, text: d.text, fmt: d.fmt, source: d.source }); return this.c.toast(t('dTplSaved'), 4000); }
        if (k === 'base') { this._flush(); d.base = d.text; await this.putDraft(d); return this.c.toast(t('dBaseSet'), 4000); }
        if (k === 'del') { const r = await this.c.dialog({ title: t('wDelete'), html: `<p>${esc(t('dDeleteAsk', { name: d.title || t('dUntitled') }))}</p>`, ok: t('wDelete'), danger: true }); if (!r.ok) return; clearTimeout(this._timer); this._timer = 0; this.w.drafts = this.w.drafts.filter((x) => x.id !== d.id); this.id = null; this.panel = null; await this.save(); return this.render(); }
        return;
      }
      if (b.dataset.restore != null) { const v = d.versions[+b.dataset.restore]; if (!v) return; this._flush(); this._setText(d, v.text, 'restore'); await this.putDraft(d); this.c.toast(t('dRestored'), 4000); return this.render(); }
      if (b.id === 'd-tr-draft' && d.tr) { return this.newDraft({ title: `${d.title || t('dUntitled')} (${t('dLang_' + d.tr.lang)})`, text: d.tr.text, base: d.tr.text, kind: d.kind, fmt: d.fmt, ai: true, source: d.source }); }
      if (p && p.kind === 'review') {
        if (b.dataset.acc != null) { p.on.add(+b.dataset.acc); return this._renderPanel(); }
        if (b.dataset.rej != null) { p.on.delete(+b.dataset.rej); return this._renderPanel(); }
        if (b.id === 'd-acc-all') { p.list.forEach((s, i) => { if (s.ok) p.on.add(i); }); return this._renderPanel(); }
        if (b.id === 'd-apply') {
          if ($('d-text').value !== p.text) { this.c.toast(t('dTextChanged'), 7000); this.panel = null; return this.render(); }   // offsets no longer match: ask again rather than guess
          const r = C.applySuggestions(d.text, p.list, [...p.on]);
          this._setText(d, r.text, 'review', true); await this.putDraft(d);
          this.c.toast(t('dApplied', { n: num(r.applied) }), 5000); this.panel = { kind: 'changes' }; return this.render();
        }
      }
    });
  }
}
