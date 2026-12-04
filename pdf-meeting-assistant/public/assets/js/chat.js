// v1.8 — "សួរ AI": a conversation with Claude inside the app, by typing or by handwriting.
//
// Three scopes decide what leaves the device with a question:
//   general    — the question (text or one image of handwriting) and the earlier turns. No document content.
//   selection  — plus the passage(s) the user marked (or the two compared passages).
//   document   — plus a few passages found ON THE DEVICE for this question (local index) and the outline.
// Nothing is sent while typing, writing, erasing or editing: only "send" and "convert to text" call the AI.
// Document conversations are saved with the document; general ones next to the notes — both encrypted.

import { t, num } from './i18n.js';
import * as SP from './speak.js';
import { renderMarkdown } from './panel.js';
import { HandwritingPad, localRecognizer, recognizeLocally } from './hwpad.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const svg = (id) => `<svg><use href="#${id}"/></svg>`;
const HW_LINE = /^\s*\*\*\s*សំណួរដែលអានបាន\s*៖?\s*\*\*\s*៖?\s*(.*)$/;
const ACTIONS = ['summarise', 'explain', 'compare', 'examples', 'meeting'];
const MAX_HISTORY = 8;

export class Chat {
  /**
   * @param ctx {askStream, postJson, store, toast, dialog, actionSheet, notes, uid, locked(), lockNow(),
   *   doc():{title, libId}|null, selectionContext(cardId?):{passages, image, title}|null,
   *   retrieve(query):{passages, outline}, consent():boolean, giveConsent(), goToRef(ref),
   *   registerRequest(id, r), unregisterRequest(id), changed(kind:'doc'|'general'), pen(), finger(), show()}
   */
  constructor(ctx) {
    Object.assign(this, ctx);
    this.general = [];                 // general conversations [{id, title, msgs, at}]
    this.docConvs = [];                // conversations of the open document
    this.cur = { general: null, doc: null };
    this.scope = 'general';
    this.inputMode = this.store.get('chatInput', 'type') === 'hw' ? 'hw' : 'type';
    this.busy = null;                  // {id, req} while an answer is streaming
    this.pinned = null;                // selection context chosen with "ask about this" on a card
    this.requestCount = 0;             // AI requests started from this panel (test instrumentation)
    this._build();
  }

  // ------------------------------------------------------------ data
  get kind() { return this.scope === 'general' ? 'general' : 'doc'; }
  get list() { return this.kind === 'general' ? this.general : this.docConvs; }
  get conv() { return this.cur[this.kind]; }
  _ensureConv() {
    let c = this.conv;
    if (!c) { c = { id: this.uid(), title: '', msgs: [], at: Date.now() }; this.list.push(c); this.cur[this.kind] = c; }
    return c;
  }
  /** General conversations loaded from the encrypted store. Returns true when unsaved ones were already in memory. */
  loadGeneral(list) {
    const mine = this.general.filter((c) => c.msgs.length);
    const ids = new Set(mine.map((c) => c.id));
    this.general = [...clean(list).filter((c) => !ids.has(c.id)), ...mine];
    if (!this.cur.general || !this.general.includes(this.cur.general)) this.cur.general = this.general[this.general.length - 1] || null;
    this.render();
    return mine.length > 0;
  }
  /** v2.1 sync: the stored list was updated from another device (already merged) — show exactly that. */
  replaceGeneral(list) {
    const curId = this.cur.general && this.cur.general.id;
    this.general = clean(list);
    this.cur.general = this.general.find((c) => c.id === curId) || this.general[this.general.length - 1] || null;
    this.render();
  }
  serializeGeneral() { return clean(this.general); }
  /** Conversations of the open document (saved inside the document's state). */
  loadDoc(list) { this.docConvs = clean(list); this.cur.doc = this.docConvs[this.docConvs.length - 1] || null; this.pinned = null; this.render(); }
  serializeDoc() { return clean(this.docConvs); }
  /** A document was opened or closed. */
  onDocument(open) {
    if (!open) { this._stop(); this.docConvs = []; this.cur.doc = null; this.pinned = null; if (this.scope !== 'general') this.scope = 'general'; }
    else if (this.scope === 'general' && !(this.cur.general && this.cur.general.msgs.length && !$('chat').hidden)) this.scope = 'document';
    this.render();
  }
  /** Locked: stop any answer in progress (nothing more is sent). */
  onLock() { this._stop(); }

  // ------------------------------------------------------------ UI skeleton
  _build() {
    const root = this.root = $('chat');
    root.innerHTML = `
      <div class="chat-head">
        <button type="button" class="chat-title" id="chat-title" aria-haspopup="true"><span id="chat-title-text"></span>${svg('i-chev')}</button>
        <button type="button" class="chat-ic" id="chat-new" aria-label="${esc(t('chatNew'))}" title="${esc(t('chatNew'))}">${svg('i-plus')}</button>
        <button type="button" class="chat-ic" id="chat-menu" aria-label="${esc(t('chatMenu'))}">⋯</button>
      </div>
      <div class="chat-scope" id="chat-scope" role="radiogroup" aria-label="${esc(t('chatScope'))}">
        ${['selection', 'document', 'general'].map((s) => `<button type="button" role="radio" data-s="${s}"><span data-i18n="chatScope_${s}">${esc(t('chatScope_' + s))}</span></button>`).join('')}
      </div>
      <div class="chat-context" id="chat-context"></div>
      <div class="chat-log" id="chat-log" aria-live="polite"></div>
      <div class="chat-quick" id="chat-quick">${ACTIONS.map((a) => `<button type="button" data-q="${a}" data-i18n="chatQ_${a}">${esc(t('chatQ_' + a))}</button>`).join('')}</div>
      <div class="chat-input" id="chat-input">
        <div class="chat-mode" role="tablist">
          <button type="button" role="tab" data-m="type" data-i18n="chatType">${esc(t('chatType'))}</button>
          <button type="button" role="tab" data-m="hw" data-i18n="chatHandwrite">${esc(t('chatHandwrite'))}</button>
        </div>
        <div class="chat-type" id="chat-type">
          <textarea id="chat-text" rows="2" lang="km" spellcheck="false" data-i18n-placeholder="chatPlaceholder" placeholder="${esc(t('chatPlaceholder'))}"></textarea>
          <button type="button" class="chat-send" id="chat-send" aria-label="${esc(t('chatSend'))}">${svg('i-send')}</button>
        </div>
        <p class="chat-unc" id="chat-unc" hidden></p>
        <div class="chat-hw" id="chat-hw" hidden>
          <div class="hw-tools" role="toolbar">
            <button type="button" id="hw-undo" aria-label="${esc(t('undo'))}">${svg('i-undo')}</button>
            <button type="button" id="hw-redo" aria-label="Redo">${svg('i-redo')}</button>
            <button type="button" id="hw-eraser" aria-pressed="false" aria-label="${esc(t('pfEraser'))}">${svg('i-eraser')}</button>
            <button type="button" id="hw-clear" data-i18n="hwClear">${esc(t('hwClear'))}</button>
            <span class="hw-sp"></span>
            <button type="button" id="hw-full" aria-pressed="false" aria-label="${esc(t('hwFull'))}">${svg('i-expand')}</button>
          </div>
          <div class="hw-grip" id="hw-grip" aria-label="${esc(t('hwResize'))}"><i></i></div>
          <div class="hw-pad" id="hw-pad"><p class="hw-hint" id="hw-hint" data-i18n="hwHint">${esc(t('hwHint'))}</p></div>
          <div class="hw-actions">
            <button type="button" class="btn-secondary" id="hw-convert" data-i18n="hwConvert">${esc(t('hwConvert'))}</button>
            <button type="button" class="btn-primary" id="hw-send">${svg('i-send')}<span data-i18n="hwSend">${esc(t('hwSend'))}</span></button>
          </div>
        </div>
      </div>`;
    this.pad = new HandwritingPad($('hw-pad'), { pen: () => this.pen(), finger: () => this.finger() });
    this.pad.addEventListener('change', () => this._padChanged());
    $('chat-scope').addEventListener('click', (e) => { const b = e.target.closest('button[data-s]'); if (b && !b.disabled) this.setScope(b.dataset.s); });
    root.querySelector('.chat-mode').addEventListener('click', (e) => { const b = e.target.closest('button[data-m]'); if (b) this.setInputMode(b.dataset.m); });
    // v1.9 QA: a quick double-tap on Send must not turn into Send + Stop (the second tap lands on the Stop button)
    $('chat-send').addEventListener('click', () => {
      if (!this.busy) { this.sendTyped(); return; }
      if (Date.now() - (this._busySince || 0) < 800) return;
      this._stop();
    });
    $('chat-text').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && window.matchMedia('(pointer: fine)').matches) { e.preventDefault(); this.sendTyped(); } });
    $('chat-text').addEventListener('input', () => { $('chat-unc').hidden = true; this._autosize(); });
    $('chat-quick').addEventListener('click', (e) => { const b = e.target.closest('button[data-q]'); if (b) this.send({ action: b.dataset.q }); });
    $('chat-new').addEventListener('click', () => this.newConversation());
    $('chat-title').addEventListener('click', () => this._pickConversation());
    $('chat-menu').addEventListener('click', () => this._menu());
    $('chat-log').addEventListener('click', (e) => this._onLogClick(e));
    $('hw-undo').addEventListener('click', () => this.pad.undo());
    $('hw-redo').addEventListener('click', () => this.pad.redo());
    $('hw-eraser').addEventListener('click', () => { const on = $('hw-eraser').getAttribute('aria-pressed') !== 'true'; $('hw-eraser').setAttribute('aria-pressed', String(on)); this.pad.setEraser(on); });
    $('hw-clear').addEventListener('click', () => this.pad.clear());
    $('hw-full').addEventListener('click', () => this.setFull(!this.root.classList.contains('hw-full')));
    $('hw-convert').addEventListener('click', () => this.convertHandwriting());
    $('hw-send').addEventListener('click', () => this.sendHandwritten());
    // drag the grip to give the writing area more or less room
    const grip = $('hw-grip');
    let drag = null;
    grip.addEventListener('pointerdown', (e) => { drag = { y: e.clientY, h: $('hw-pad').offsetHeight, id: e.pointerId }; try { grip.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ } e.preventDefault(); });
    grip.addEventListener('pointermove', (e) => { if (!drag || e.pointerId !== drag.id) return; this._setPadHeight(drag.h + (drag.y - e.clientY)); });
    const end = (e) => { if (drag && e.pointerId === drag.id) { drag = null; this.store.set('hwH', $('hw-pad').offsetHeight); } };
    grip.addEventListener('pointerup', end); grip.addEventListener('pointercancel', end);
    this._setPadHeight(this._padDefault());
    this.setInputMode(this.inputMode, true);
    this.render();
  }
  _padDefault() { return this.store.get('hwH', 0) || (window.innerHeight < 700 ? 150 : Math.max(170, Math.min(240, Math.round(window.innerHeight * 0.27)))); }
  _setPadHeight(h) {
    const max = Math.max(200, Math.round(window.innerHeight * 0.62));
    $('hw-pad').style.height = Math.max(150, Math.min(max, Math.round(h))) + 'px';
    if (this.pad) this.pad.resize();
  }
  _autosize() { const ta = $('chat-text'); ta.style.height = 'auto'; ta.style.height = Math.min(160, ta.scrollHeight + 2) + 'px'; }
  _padChanged() {
    $('hw-undo').disabled = !this.pad.canUndo; $('hw-redo').disabled = !this.pad.canRedo;
    $('hw-hint').hidden = !this.pad.isEmpty || !!this.pad.cur;
    $('hw-send').disabled = this.pad.isEmpty || !!this.busy; $('hw-convert').disabled = this.pad.isEmpty || !!this.converting;
    // writing close to the bottom edge: offer another line without having to ask (not in full-screen, which is already large)
    const ph = $('hw-pad').offsetHeight;                              // 0 while the writing area is hidden
    if (ph > 0 && !this.pad.isEmpty && !this.root.classList.contains('hw-full') && this.pad.inkBottom() > ph - 34) this._setPadHeight($('hw-pad').offsetHeight + 64);
  }

  setInputMode(m, silent = false) {
    this.inputMode = m === 'hw' ? 'hw' : 'type';
    if (!silent) this.store.set('chatInput', this.inputMode);
    this.root.querySelectorAll('.chat-mode button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.m === this.inputMode)));
    $('chat-type').hidden = this.inputMode !== 'type';
    $('chat-hw').hidden = this.inputMode !== 'hw';
    this.root.classList.toggle('hw-mode', this.inputMode === 'hw');
    if (this.inputMode !== 'hw') this.setFull(false);
    if (this.inputMode === 'hw') {
      // v1.9 QA: a short screen (phone held sideways) has no room for the writing area beside the conversation:
      // writing opens in the full-screen writing mode there (the button beside it returns as before)
      if (!silent && window.innerHeight < 520 && !this.root.classList.contains('hw-full')) this.setFull(true);
      requestAnimationFrame(() => { this.pad.resize(); this._padChanged(); });
    }
  }
  /** Full-screen writing: the pad covers the screen so a whole question fits comfortably. */
  setFull(on) {
    this.root.classList.toggle('hw-full', !!on);
    $('hw-full').setAttribute('aria-pressed', String(!!on));
    if (on) $('hw-pad').style.height = ''; else this._setPadHeight(this._padDefault());
    requestAnimationFrame(() => { this.pad.resize(); this._padChanged(); });
  }

  setScope(s) {
    if (s !== 'general' && !this.doc()) return;
    if (s === 'selection' && !this._selCtx()) { this.toast(t('chatNoSelection')); return; }
    this.scope = s;
    this.render();
  }
  /** "Ask about this" on an answer or comparison card: continue with that content without marking it again. */
  askAbout(cardId) {
    const c = this.selectionContext(cardId);
    if (!c) return;
    this.pinned = { cardId, ...c };
    this.scope = 'selection';
    this.show();
    this.render();
    if (this.inputMode === 'type') setTimeout(() => $('chat-text').focus({ preventScroll: true }), 80);
  }
  _selCtx() { return this.pinned || this.selectionContext(null); }

  // ------------------------------------------------------------ rendering
  render() {
    if (!this.root) return;
    const doc = this.doc();
    const sel = doc ? this._selCtx() : null;
    if (this.scope !== 'general' && !doc) this.scope = 'general';
    if (this.scope === 'selection' && !sel) this.scope = 'document';
    $('chat-scope').querySelectorAll('button').forEach((b) => {
      const s = b.dataset.s;
      b.setAttribute('aria-checked', String(s === this.scope));
      b.disabled = (s !== 'general' && !doc) || (s === 'selection' && !sel);
    });
    const ctxEl = $('chat-context');
    if (this.scope === 'selection' && sel) ctxEl.innerHTML = `<b>${esc(sel.title)}</b><span>${esc((sel.passages.map((p) => p.text).join(' … ') || t('selectedImage')).slice(0, 160))}</span>`;
    else if (this.scope === 'document' && doc) ctxEl.innerHTML = `<b>${esc(doc.title)}</b><span>${esc(t('chatDocHint'))}</span>`;
    else ctxEl.innerHTML = `<span>${esc(t(doc ? 'chatGeneralHintDoc' : 'chatGeneralHint'))}</span>`;
    const c = this.conv;
    ctxEl.classList.toggle('compact', !!(c && c.msgs.length) && this.scope !== 'general');   // once a conversation is running the hint gives its room to the answers
    ctxEl.hidden = !!(c && c.msgs.length) && this.scope === 'general';
    $('chat-title-text').textContent = c && c.title ? c.title : t(this.kind === 'general' ? 'chatTitleGeneral' : 'chatTitleDoc');
    const log = $('chat-log');
    log.innerHTML = '';
    if (!c || !c.msgs.length) log.innerHTML = `<div class="chat-empty"><p>${esc(t('chatEmpty1'))}</p><p class="muted">${esc(t('chatEmpty2'))}</p></div>`;
    else for (const m of c.msgs) log.appendChild(this._msgEl(m));
    this._syncBusy();
    log.scrollTop = log.scrollHeight;
  }
  _syncBusy() {
    const busy = !!this.busy;
    const c = this.conv;
    const last = c && c.msgs[c.msgs.length - 1];
    const answered = !!last && last.role === 'assistant' && !last.error && !!last.text;
    const sel = this.scope === 'selection';
    $('chat-quick').hidden = busy || !(answered || sel || this.scope === 'document');
    $('chat-quick').querySelectorAll('button').forEach((b) => { b.hidden = b.dataset.q === 'compare' ? !(sel && this._selCtx() && this._selCtx().passages.length >= 2) : (b.dataset.q === 'explain' || b.dataset.q === 'examples' || b.dataset.q === 'meeting') && !answered && !sel; });
    const send = $('chat-send');
    send.innerHTML = busy ? '■' : svg('i-send');
    send.setAttribute('aria-label', t(busy ? 'chatStop' : 'chatSend'));
    send.classList.toggle('stop', busy);
    if (this.pad) this._padChanged();
  }
  _msgEl(m) {
    const el = document.createElement('div');
    el.className = `chat-msg ${m.role}${m.error ? ' err' : ''}`;
    el.dataset.id = m.id;
    if (m.role === 'user') {
      const label = m.action ? `<span class="chat-act">${esc(t('chatQ_' + m.action))}</span>` : '';
      const img = m.hw ? `<img class="chat-hwimg" alt="${esc(t('chatHandwritten'))}" src="${m.hw}">` : '';
      const read = m.hw && m.text ? `<p class="chat-read${m.uncertain ? ' unc' : ''}"><b>${esc(t('chatRead'))}</b> ${esc(m.text)}${m.uncertain ? `<small>${esc(t('chatUncertain'))}</small>` : ''}</p>` : '';
      const txt = !m.hw && m.text ? `<p>${esc(m.text)}</p>` : '';
      el.innerHTML = `<div class="chat-bubble">${label}${img}${read}${txt}</div><div class="chat-scopetag">${esc(t('chatScope_' + (m.scope || 'general')))}</div>`;
      return el;
    }
    if (m.error) {
      const key = 'err_' + m.error;
      let msg = t(key); if (msg === key) msg = t('err_api_error');
      el.innerHTML = `<div class="chat-bubble"><span>${esc(m.error === 'offline' ? t('chatOffline') : msg)}</span>${/^(api_auth|api_billing|api_model|budget_|rate_day|api_not_configured|refusal)/.test(m.error) ? '' : `<button type="button" class="more-btn" data-a="retry">${svg('i-retry')} ${esc(t('retry'))}</button>`}</div>`;
      return el;
    }
    const pending = this.busy && this.busy.id === m.id;
    el.innerHTML = `<div class="chat-bubble"><div class="chat-body">${this._html(m)}</div>${pending && !m.text ? `<div class="chat-wait"><span class="spinner"></span>${esc(t(m.stage || 'thinking'))}</div>` : ''}</div>
      ${pending ? '' : `<div class="chat-foot"><button type="button" class="more-btn" data-a="copy">${esc(t('cmpCopy'))}</button>${SP.supported() ? `<button type="button" class="more-btn" data-a="speak">${esc(t('kSpeak'))}</button>` : ''}<button type="button" class="more-btn note-btn" data-a="note">${svg('i-notes')} ${esc(t('toNotes'))}</button></div>`}`;
    return el;
  }
  /** Answer as HTML: escaped Markdown, with [n] turned into reference chips — only for passages that were really sent. */
  _html(m) {
    let html = renderMarkdown(m.text || '');
    const refs = m.refs || [];
    html = html.replace(/\[(\d{1,2})\]/g, (all, n) => {
      const r = refs.find((x) => x.id === +n);
      if (!r) return '';                                              // a number the AI made up: dropped, never shown as a reference
      return `<button type="button" class="cite chat-cite" data-ref="${r.id}" title="${esc(r.label)}">${esc(r.short || r.label)}</button>`;
    });
    return html;
  }
  _update(m) {
    const el = $('chat-log').querySelector(`.chat-msg[data-id="${m.id}"]`);
    if (!el) return;
    const log = $('chat-log');
    const stick = log.scrollHeight - log.scrollTop - log.clientHeight < 80;
    el.replaceWith(this._msgEl(m));
    if (stick) log.scrollTop = log.scrollHeight;
  }

  // ------------------------------------------------------------ sending
  sendTyped() {
    const ta = $('chat-text');
    const text = ta.value.trim();
    if (!text || this.busy) return;
    ta.value = ''; this._autosize(); $('chat-unc').hidden = true;
    this.send({ text });
  }
  /** Workflow A: the handwriting image is the question — read and answered in ONE request. */
  async sendHandwritten() {
    if (this.pad.isEmpty || this.busy || this.locked()) return;
    const img = this.pad.toImage();
    if (!img) return;
    // ask for consent BEFORE the pad is cleared, so declining never loses what was written
    if (this.scope === 'document' && !this.consent()) {
      const r = await this.dialog({ title: t('chatConsentTitle'), html: t('chatConsentBody'), ok: t('sendToClaude') });
      if (!r.ok) return;
      this.giveConsent();
    }
    if (!navigator.onLine) { this.toast(t('chatOffline')); return; }
    this.setFull(false);
    this.pad.clear(true);
    this.send({ image: img });
  }
  /**
   * Workflow B: turn the handwriting into editable text first. On-device recognition is used when the
   * browser has it for Khmer; otherwise one AI reading (the only request made here).
   */
  async convertHandwriting() {
    if (this.pad.isEmpty || this.converting || this.locked()) return;
    const img = this.pad.toImage();
    this.converting = true; $('hw-convert').disabled = true; $('hw-convert').textContent = t('hwConverting');
    let res = null, local = false;
    try {
      const rec = await localRecognizer('km');
      if (rec) { const text = await recognizeLocally(rec, this.pad.toRecognizerStrokes()); if (text && text.trim()) { res = { readable: true, text: text.trim(), uncertain: [] }; local = true; } }
    } catch (_) { /* fall through to the AI reading */ }
    try {
      if (!res) {
        if (!navigator.onLine) throw Object.assign(new Error('offline'), { code: 'offline' });
        this.requestCount++;
        res = await this.postJson('api/handwriting.php', { image: img.data });
      }
      if (!res.readable || !res.text) { this.toast(t('hwUnreadable')); return; }
      this.setFull(false);
      this.setInputMode('type');
      const ta = $('chat-text');
      ta.value = (ta.value.trim() ? ta.value.trim() + ' ' : '') + res.text;
      this._autosize();
      const unc = (res.uncertain || []).filter(Boolean);
      const marked = /\[\?\]|\[…\]/.test(res.text);
      const u = $('chat-unc');
      u.hidden = false;
      u.className = 'chat-unc' + (unc.length || marked ? ' warn' : '');
      u.textContent = unc.length || marked ? `${t('hwCheckWords')}${unc.length ? ' ' + unc.join(' · ') : ''}` : t(local ? 'hwConvertedLocal' : 'hwConverted');
      this.pad.clear(true);
      ta.focus({ preventScroll: true });
    } catch (e) {
      const code = e && e.code ? e.code : 'net';
      if (code === 'unauthorized' || code === 'bad_csrf') { this.lockNow(); return; }
      const key = 'err_' + code;
      this.toast(code === 'offline' ? t('chatOffline') : (t(key) === key ? t('err_api_error') : t(key)));
    } finally {
      this.converting = false; $('hw-convert').textContent = t('hwConvert'); this._padChanged();
    }
  }

  /** One turn. opts: {text?, image?, action?} */
  async send(opts) {
    if (this.busy || this.locked()) return;
    const scope = this.scope;
    const conv = this._ensureConv();
    const user = { id: this.uid(), role: 'user', text: opts.text || '', action: opts.action || '', scope, at: Date.now() };
    if (opts.image) { user.hw = opts.image.thumb || opts.image.url; user.hwData = opts.image.data; }
    conv.msgs.push(user);
    if (!conv.title) conv.title = (user.text || (user.action ? t('chatQ_' + user.action) : t('chatHandwritten'))).slice(0, 48);
    conv.at = Date.now();
    await this._answer(conv, user);
  }
  async _answer(conv, user) {
    const kind = this.kind;
    const a = { id: this.uid(), role: 'assistant', text: '', refs: [], scope: user.scope, at: Date.now(), stage: 'thinking' };
    conv.msgs.push(a);
    this.busy = { id: a.id, req: null };
    this._busySince = Date.now();
    this.render();
    const fail = (code) => { a.error = code; a.text = ''; this.busy = null; this.unregisterRequest(a.id); this.render(); };
    try {
      if (!navigator.onLine) { fail('offline'); return; }
      const payload = { requestId: this.uid(), scope: user.scope, question: user.text || '', action: user.action || '', history: this._history(conv, user), docTitle: '', passages: [], images: [] };
      let question = user.text;
      if (user.hwData) payload.images.push({ role: 'handwriting', data: user.hwData });
      if (user.scope !== 'general') {
        const doc = this.doc();
        payload.docTitle = doc ? doc.title : '';
        if (user.scope === 'selection') {
          const sel = this._selCtx();
          if (!sel) { fail('internal'); return; }
          payload.passages = sel.passages.map((p) => ({ id: p.id, label: p.label, text: p.text }));
          a.refs = sel.passages.map((p) => ({ id: p.id, label: p.label, short: p.short, page: p.page, rectN: p.rectN }));
          // a marked region of a scanned page has no text: its picture is sent instead (the region only, not the page)
          if (sel.getImage && !sel.passages.some((p) => p.text)) { const img = await sel.getImage(); if (img) payload.images.push({ role: 'selection', data: img }); }
        } else {
          // Current document: the passages are chosen on the device from the local index. A handwritten
          // question has no text to search with, so it is read first (one extra, small request).
          if (!this.consent()) {
            const r = await this.dialog({ title: t('chatConsentTitle'), html: t('chatConsentBody'), ok: t('sendToClaude') });
            if (!r.ok) { conv.msgs.splice(conv.msgs.indexOf(a), 1); conv.msgs.splice(conv.msgs.indexOf(user), 1); this.busy = null; this.render(); return; }
            this.giveConsent();
          }
          if (!question && user.hwData) {
            a.stage = 'chatReading'; this._update(a);
            this.requestCount++;
            const hw = await this.postJson('api/handwriting.php', { image: user.hwData });
            if (!hw.readable || !hw.text) { conv.msgs.splice(conv.msgs.indexOf(a), 1); user.unreadable = true; this.busy = null; this.render(); this.toast(t('hwUnreadable')); return; }
            user.text = question = hw.text; user.uncertain = (hw.uncertain || []).length > 0 || /\[\?\]|\[…\]/.test(hw.text);
            payload.question = question; payload.images = [];
            a.stage = 'thinking'; this._update(user); this._update(a);
          }
          const prevQ = [...conv.msgs].reverse().find((x) => x.role === 'user' && x !== user && x.text);
          const found = this.retrieve(question || (prevQ ? prevQ.text : ''));
          payload.passages = found.passages.map((p) => ({ id: p.id, label: p.label, text: p.text }));
          payload.outline = found.outline;
          a.refs = found.passages.map((p) => ({ id: p.id, label: p.label, short: p.short, page: p.page, rectN: p.rectN }));
        }
      }
      if (!conv.msgs.includes(a)) return;
      const t0 = performance.now();
      this.requestCount++;
      const req = this.askStream(payload, {
        onDelta: (txt) => { a.raw = (a.raw || '') + txt; this._split(a, user); this._update(a); },
        onDone: (meta) => {
          this._split(a, user, true);
          a.ms = Math.round(performance.now() - t0); delete a.raw; delete a.stage;
          delete user.hwData;                                        // the image was needed once; the reading is kept as text
          this.busy = null; this.unregisterRequest(a.id);
          this.render();
          this.changed(kind);                                        // the answer was paid for: keep it
          void meta;
        },
        onError: (err) => {
          if (err.code === 'unauthorized' || err.code === 'bad_csrf') { fail('unauthorized'); this.lockNow(); return; }
          fail(!navigator.onLine ? 'offline' : (err.code || 'api_error'));
        },
      }, 'api/chat.php');
      this.busy.req = req;
      this.registerRequest(a.id, req);
    } catch (e) {
      const code = e && e.code ? e.code : 'internal';
      if (code === 'unauthorized' || code === 'bad_csrf') { fail('unauthorized'); this.lockNow(); return; }
      fail(code);
    }
  }
  /** Separate the "what I read" line of a handwritten question from the answer. */
  _split(a, user, final = false) {
    let raw = a.raw || '';
    if (user.hw && !user.textFromUser) {
      const nl = raw.indexOf('\n');
      const first = nl >= 0 ? raw.slice(0, nl) : (final ? raw : '');
      const m = first && HW_LINE.exec(first);
      if (m) { user.text = m[1].trim(); user.uncertain = /\[\?\]|\[…\]/.test(user.text); raw = raw.slice(nl >= 0 ? nl + 1 : raw.length); if (!user._shown || final) { user._shown = true; this._update(user); } }
      else if (nl < 0 && !final && /^\s*\*\*/.test(raw)) raw = '';   // the reading line is still arriving
    }
    a.text = raw.replace(/^\s+/, '');
  }
  /** Earlier turns, shortened: enough for follow-up questions, small enough to keep the cost down. */
  _history(conv, upto) {
    const out = [];
    for (const m of conv.msgs) {
      if (m === upto) break;
      if (m.error || (m.role === 'assistant' && !m.text)) continue;
      const text = m.role === 'user' ? (m.text || (m.action ? t('chatQ_' + m.action) : '')) : m.text;
      if (!text) continue;
      out.push({ role: m.role, text: text.replace(/\[(\d{1,2})\]/g, '').slice(0, m.role === 'user' ? 800 : 1600) });
    }
    return out.slice(-MAX_HISTORY);
  }
  _stop() {
    const b = this.busy;
    if (!b) return;
    if (b.req) b.req.abort();
    this.unregisterRequest(b.id);
    this.busy = null;
    for (const c of [...this.general, ...this.docConvs]) { const m = c.msgs.find((x) => x.id === b.id); if (m) { if (m.text) { delete m.raw; delete m.stage; this.changed(this.general.includes(c) ? 'general' : 'doc'); } else c.msgs.splice(c.msgs.indexOf(m), 1); } }
    this.render();
  }
  _retry(id) {
    const conv = this.conv;
    if (!conv || this.busy) return;
    const i = conv.msgs.findIndex((m) => m.id === id);
    if (i < 1) return;
    const user = conv.msgs[i - 1];
    conv.msgs.splice(i, 1);
    const keep = this.scope; this.scope = user.scope === 'general' ? 'general' : (user.scope === 'selection' && this._selCtx() ? 'selection' : (this.doc() ? user.scope : 'general'));
    void keep;
    this._answer(conv, user);
  }

  // ------------------------------------------------------------ message actions
  _onLogClick(e) {
    const cite = e.target.closest('.chat-cite');
    const msgEl = e.target.closest('.chat-msg');
    if (!msgEl) return;
    const m = this.conv && this.conv.msgs.find((x) => x.id === msgEl.dataset.id);
    if (!m) return;
    if (cite) { const r = (m.refs || []).find((x) => x.id === +cite.dataset.ref); if (r) this.goToRef(r); return; }
    const b = e.target.closest('button[data-a]');
    if (!b) return;
    if (b.dataset.a === 'retry') this._retry(m.id);
    else if (b.dataset.a === 'copy') this._copy(this._plain(m));
    else if (b.dataset.a === 'speak') {   // v3.2 read aloud (device voice only)
      const r = SP.speak(this._plain(m), { id: 'c' + m.id, onState: (st) => { b.textContent = t(st === 'playing' || st === 'paused' ? 'speakStop' : 'kSpeak'); } });
      if (r === 'no-voice') { b.textContent = t('speakNoVoiceShort'); b.title = t('speakNoVoice'); }
    }
    else if (b.dataset.a === 'note') this._toNotes(m);
  }
  _plain(m) {
    const refs = m.refs || [];
    return (m.text || '').replace(/\[(\d{1,2})\]/g, (all, n) => { const r = refs.find((x) => x.id === +n); return r ? ` (${r.label})` : ''; }).replace(/^#{1,6}\s+/gm, '').replace(/\*\*/g, '').trim();
  }
  async _copy(text) {
    try { await navigator.clipboard.writeText(text); this.toast(t('cmpCopied')); }
    catch (_) { const ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select(); let ok = false; try { ok = document.execCommand('copy'); } catch (__) { /* ignore */ } ta.remove(); this.toast(t(ok ? 'cmpCopied' : 'notesCopyFailed')); }
  }
  _toNotes(m) {
    const conv = this.conv;
    const i = conv.msgs.indexOf(m);
    const q = i > 0 && conv.msgs[i - 1].role === 'user' ? conv.msgs[i - 1] : null;
    const refs = m.refs || [];
    const md = (m.text || '').replace(/\[(\d{1,2})\]/g, (all, n) => { const r = refs.find((x) => x.id === +n); return r ? ` (${r.label})` : ''; });
    const answerHtml = renderMarkdown(md).replace(/<h3>/g, '<p><b>').replace(/<\/h3>/g, '</b></p>').replace(/ class="[^"]*"/g, '');
    const doc = this.doc();
    this.notes.addPassage({ ref: `${t('chatTab')}${m.scope !== 'general' && doc ? ' · ' + doc.title : ''}`, quote: q ? (q.text || (q.action ? t('chatQ_' + q.action) : t('chatHandwritten'))) : '', answerHtml });
    this.toast(t('addedToNotes'));
  }

  // ------------------------------------------------------------ conversations
  newConversation() {
    if (this.busy) this._stop();
    const cur = this.conv;
    if (cur && !cur.msgs.length) return;
    this.cur[this.kind] = null;
    if (this.kind === 'doc') this.pinned = null;
    this.render();
    if (this.inputMode === 'type') $('chat-text').focus({ preventScroll: true });
  }
  async _pickConversation() {
    const list = this.list.filter((c) => c.msgs.length);
    if (!list.length) { this.toast(t('chatNoSaved')); return; }
    const k = await this.actionSheet(t(this.kind === 'general' ? 'chatListGeneral' : 'chatListDoc'), list.slice().reverse().map((c) => [c.id, `${c.title || t('chatHandwritten')} · ${num(c.msgs.filter((m) => m.role === 'user').length)} ${t('chatQuestions')}`]));
    if (!k) return;
    if (this.busy) this._stop();
    this.cur[this.kind] = this.list.find((c) => c.id === k) || null;
    this.render();
  }
  async _menu() {
    const c = this.conv, has = c && c.msgs.length;
    const k = await this.actionSheet(t('chatTab'), [['new', t('chatNew')], ['list', t(this.kind === 'general' ? 'chatListGeneral' : 'chatListDoc')], ...(has ? [['export', t('chatExport')], ['delete', t('chatDelete'), 'danger']] : [])]);
    if (k === 'new') this.newConversation();
    else if (k === 'list') this._pickConversation();
    else if (k === 'export') this._export(c);
    else if (k === 'delete') {
      const r = await this.dialog({ title: t('chatDelete'), html: `<p>${esc(t('chatDeleteBody'))}</p>`, ok: t('remove'), danger: true });
      if (!r.ok) return;
      if (this.busy) this._stop();
      const kind = this.kind;
      const i = this.list.indexOf(c);
      if (i >= 0) this.list.splice(i, 1);
      this.cur[kind] = this.list[this.list.length - 1] || null;
      this.render();
      this.changed(kind);
    }
  }
  /** The whole conversation as plain text. */
  textOf(c) {
    const doc = this.doc();
    const lines = [`${t('chatTab')}${this.kind === 'doc' && doc ? ' — ' + doc.title : ''}`, new Date(c.at).toLocaleString(), ''];
    for (const m of c.msgs) {
      if (m.error) continue;
      if (m.role === 'user') lines.push(`■ ${t('chatYou')} (${t('chatScope_' + (m.scope || 'general'))}): ${m.text || (m.action ? t('chatQ_' + m.action) : t('chatHandwritten'))}`);
      else lines.push(`□ AI: ${this._plain(m)}`, '');
    }
    return lines.join('\n');
  }
  async _export(c) {
    const blob = new Blob([this.textOf(c)], { type: 'text/plain;charset=utf-8' });
    const name = `ask-ai-${new Date().toISOString().slice(0, 10)}.txt`;
    if (typeof globalThis.__masSaveFile === 'function') { try { if (await globalThis.__masSaveFile(blob, name)) { this.toast(t('notesExported')); return; } } catch (_) { return; } }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    this.toast(t('notesExported'));
  }
}

/** Only finished, well-formed conversations are stored; handwriting images are kept as small thumbnails only. */
function clean(list) {
  const out = [];
  for (const c of Array.isArray(list) ? list : []) {
    if (!c || !c.id || !Array.isArray(c.msgs)) continue;
    const msgs = [];
    for (const m of c.msgs) {
      if (!m || !m.id || (m.role !== 'user' && m.role !== 'assistant') || m.error) continue;
      if (m.role === 'assistant' && !m.text) continue;
      const o = { id: m.id, role: m.role, text: String(m.text || ''), scope: m.scope || 'general', at: m.at || 0 };
      if (m.role === 'user') { if (m.action) o.action = m.action; if (m.hw) o.hw = m.hw; if (m.uncertain) o.uncertain = true; }
      else { o.refs = (m.refs || []).map((r) => ({ id: r.id, label: r.label, short: r.short, page: r.page, rectN: r.rectN })); if (m.ms) o.ms = m.ms; }
      msgs.push(o);
    }
    // drop a trailing question that never got an answer
    while (msgs.length && msgs[msgs.length - 1].role === 'user') msgs.pop();
    if (msgs.length) out.push({ id: c.id, title: String(c.title || '').slice(0, 80), msgs, at: c.at || 0 });
  }
  return out;
}
