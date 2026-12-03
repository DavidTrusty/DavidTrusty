// Private document library "ឯកសាររបស់ខ្ញុំ" (v1.5): home screen, saving documents to the
// encrypted on-device vault, autosave of the working state, restore, backup.
// The save indicator shows "saved" ONLY after the vault transaction has committed.
import { Vault, VaultError, isSupported } from './vault.js';
import { saveFile } from './scanner.js';
import { t, num } from './i18n.js';

const $ = (id) => document.getElementById(id);
/** File-type badge for a stored document (from what was saved; nothing is opened). */
function typeOf(d) {
  if (d.scan) return { k: 'scan', label: t('typeScan') };
  if (d.kind === 'image') return { k: 'img', label: t('typeImage') };
  const ext = String(d.name || '').toLowerCase().match(/\.([a-z0-9]+)$/);
  const e = ext ? ext[1] : 'pdf';
  if (e === 'docx' || e === 'doc') return { k: 'word', label: 'Word' };
  if (e === 'pdf') return { k: 'pdf', label: 'PDF' };
  return { k: 'other', label: e.toUpperCase().slice(0, 4) };
}
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ls = {
  get(k, d) { try { const v = localStorage.getItem('mas.' + k); return v == null ? d : JSON.parse(v); } catch (_) { return d; } },
  set(k, v) { try { localStorage.setItem('mas.' + k, JSON.stringify(v)); } catch (_) { /* ignore */ } },
};
const fmtSize = (b) => (b >= 1048576 ? (b / 1048576).toFixed(b >= 10485760 ? 0 : 1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB');
const fmtDate = (ms) => { const d = new Date(ms); return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

export class Library {
  /**
   * @param {object} c app callbacks:
   *  dialog, toast, actionSheet, online():bool, verifyPassword(pw):Promise<bool>,
   *  collectState():object|null, currentDoc():object|null, openStored(doc, files, state):Promise<bool>,
   *  notesGet():string, notesSet(html), goHome()
   */
  constructor(c) {
    this.c = c;
    this.vault = null;
    this.supported = isSupported();
    this.prepared = null;        // password key derived at sign-in, before the vault exists
    this.docs = [];
    this.filter = { q: '', chip: 'all' };
    this.status = 'idle';        // idle | saving | saved | failed
    this.dirty = false; this.notesDirty = false;
    this.saving = null;          // promise of the running save
    this.timer = 0; this.retry = 0;
    this.failReason = '';
    this._bind();
  }

  // ------------------------------------------------------------------ lifecycle
  async init() {
    if (!this.supported) return;
    try { this.vault = await Vault.open(); } catch (_) { this.vault = null; this.supported = false; }
  }
  get exists() { return !!(this.vault && this.vault.exists); }
  get active() { return !!(this.vault && this.vault.exists && this.vault.unlocked); }

  /** After a successful sign-in with the password in hand. Returns 'ok' | 'none' | 'mismatch'. */
  async onPassword(password) {
    if (!this.vault) return 'none';
    if (!this.vault.exists) { this.prepared = await Vault.prepare(password); return 'none'; }
    if (await this.vault.unlock(password)) { await this._afterUnlock(); return 'ok'; }
    return 'mismatch';
  }
  /** Offline / quick unlock: does the password open the vault on this device? */
  async tryLocal(password) {
    if (!this.exists) return false;
    if (!(await this.vault.unlock(password))) return false;
    await this._afterUnlock();
    return true;
  }
  async tryCached(maxAgeMs) {
    if (!this.exists) return false;
    if (!(await this.vault.restoreCached(maxAgeMs))) return false;
    await this._afterUnlock(false);
    return true;
  }
  async rewrap(oldPw, newPw) {
    if (!this.exists) return true;
    const ok = await this.vault.rewrap(oldPw, newPw);
    if (ok && !this.vault.unlocked) { await this.vault.unlock(newPw); await this._afterUnlock(); }
    return ok;
  }
  async _afterUnlock(cache = true) {
    if (cache) await this.vault.cacheKey().catch(() => {});
    await this._loadNotes();
    await this.refresh();
    if (this.c.onUnlocked) this.c.onUnlocked();
  }
  touch() { if (this.active) this.vault.touchCache(); }

  /** Lock: write everything first, then drop the key. Saved data stays (encrypted). */
  async lock() {
    await this.flush();
    if (this.c.onLocked) this.c.onLocked();
    if (this.vault) { this.vault.lock(); await this.vault.clearCache(); }
    this.prepared = null;
    this.render();
  }

  // ------------------------------------------------------------------ enabling (explicit permission)
  async enable() {
    if (!this.vault) { await this.c.dialog({ title: t('myDocs'), html: `<p>${esc(t('libUnsupported'))}</p>`, cancel: null }); return false; }
    if (this.active) return true;
    if (this.vault.exists) return false;
    let prep = this.prepared;
    if (!prep) {
      // Signed in from a remembered session: confirm the password once (checked by the server).
      if (!this.c.online()) { await this.c.dialog({ title: t('myDocs'), html: `<p>${esc(t('libNeedOnlineOnce'))}</p>`, cancel: null }); return false; }
      const r = await this.c.dialog({ title: t('libEnable'), html: `<p>${esc(t('libEnterPw'))}</p>`, ok: t('libEnableOk'), input: { type: 'password' } });
      if (!r.ok || !r.value) return false;
      if (!(await this.c.verifyPassword(r.value))) { this.c.toast(t('wrongPassword'), 4000); return false; }
      prep = await Vault.prepare(r.value);
    }
    try {
      await this.vault.create(prep);
      this.prepared = null;
      await this.vault.cacheKey().catch(() => {});
      const persisted = await this.vault.persist();
      ls.set('lib.on', true);
      if (this.c.calSet) this.c.calSet(null);   // v2.0: a new, empty calendar
      // bring along notes typed before the library was switched on
      this.notesDirty = !!this.c.notesGet().trim();
      await this.refresh();
      if (this.c.onUnlocked) this.c.onUnlocked();
      this.c.toast(t(persisted ? 'libEnabled' : 'libEnabledNoPersist'), 5000);
      if (this.c.onChange) this.c.onChange();
      const cur = this.c.currentDoc();
      if (cur && !cur.libId && this.c.saveCurrent) await this.c.saveCurrent();
      this._schedule(50);
      return true;
    } catch (e) {
      await this.c.dialog({ title: t('saveFailed'), html: `<p>${esc(this._why(e))}</p>`, cancel: null });
      return false;
    }
  }

  async disable() {
    if (!this.exists) return;
    const r = await this.c.dialog({ title: t('libDisable'), html: `<p>${esc(t('libDisableBody', { n: num(this.docs.length) }))}</p>`, ok: t('libDisableOk'), danger: true });
    if (!r.ok) return;
    if (this.c.onLocked) this.c.onLocked();
    clearTimeout(this.timer);
    this.dirty = this.notesDirty = false;
    await this.vault.destroy();
    ls.set('lib.on', false); ls.set('lib.count', 0);
    const cur = this.c.currentDoc(); if (cur) cur.libId = null;
    this.docs = [];
    this._setStatus('idle');
    if (this.c.onChange) this.c.onChange();
    this.render();
    this.c.toast(t('libDisabled'));
  }

  // ------------------------------------------------------------------ saving documents
  /** Is this file already in the library? (same name and size) */
  find(name, size) { return this.docs.find((d) => !d.scan && d.name === name && d.size === size && !d.damaged) || null; }

  /**
   * Store a newly opened document. files: [{name,type,role,info,data:Blob}]
   * Returns the library id, or null if it could not be saved (status shows the failure).
   */
  async addDocument(meta, files) {
    if (!this.active) return null;
    this._setStatus('saving');
    try {
      const d = await this.vault.addDoc(meta, files);
      this._refreshSeq = (this._refreshSeq || 0) + 1; this.docs.unshift(d);
      ls.set('lib.count', this.docs.length);
      this._setStatus('saved');
      this.render();
      return d.id;
    } catch (e) {
      this._fail(e);
      return null;
    }
  }

  async replaceFiles(id, files, patch) {
    if (!this.active) return false;
    this._setStatus('saving');
    try {
      const d = await this.vault.replaceFiles(id, files, patch);
      this._refreshSeq = (this._refreshSeq || 0) + 1; const i = this.docs.findIndex((x) => x.id === id); if (i >= 0) this.docs[i] = d;
      this._setStatus('saved');
      return true;
    } catch (e) { this._fail(e); return false; }
  }

  // ------------------------------------------------------------------ autosave
  /** Something changed in the open document (annotation, answer, position, bookmark…). */
  markDirty(delay = 1200, quiet = false) {
    const cur = this.c.currentDoc();
    if (!this.active || !cur || !cur.libId) return;
    const was = this.dirty;
    this.dirty = true;
    // reading position changes are saved silently (no flicker of the indicator while scrolling)
    if (!quiet && this.status !== 'failed') this._setStatus('saving');
    if (quiet && was) return;                 // a save is already scheduled
    this._schedule(delay);
  }
  markNotesDirty() {
    if (!this.active) return;
    this.notesDirty = true;
    if (this.status !== 'failed') this._setStatus('saving');
    this._schedule(900);
  }
  /** v2.0: the calendar (events, fired reminders) changed — save it encrypted like notes. */
  markCalDirty() {
    if (!this.active) return;
    this.calDirty = true;
    this._schedule(500);
  }
  markChatsDirty() {
    if (!this.active) return;
    this.chatsDirty = true;
    if (this.status !== 'failed') this._setStatus('saving');
    this._schedule(700);
  }
  _schedule(ms) { clearTimeout(this.timer); this.timer = setTimeout(() => this.flush(), ms); }

  /** Write pending changes now. Resolves when they are committed (or the failure is shown). */
  async flush() {
    clearTimeout(this.timer);
    if (this.saving) { await this.saving.catch(() => {}); }
    if (!this.active || (!this.dirty && !this.notesDirty && !this.chatsDirty && !this.calDirty)) return this.status !== 'failed';
    this.saving = this._save();
    try { return await this.saving; } finally { this.saving = null; }
  }

  async _save() {
    const cur = this.c.currentDoc();
    const doDoc = this.dirty && cur && cur.libId, doNotes = this.notesDirty, doChats = !!this.chatsDirty && !!this.c.chatsGet, doCal = !!this.calDirty && !!this.c.calGet;
    this.dirty = false; this.notesDirty = false; this.chatsDirty = false; this.calDirty = false;
    try {
      if (doDoc) {
        const st = this.c.collectState();
        if (st) {
          const lastPage = Number.isInteger(st.page) ? st.page : (st.pos ? st.pos.index : 0);
          await this.vault.saveState(cur.libId, st, { lastPage, pageCount: st.pageCount || 0, marks: st.marks || 0 });
          const d = this.docs.find((x) => x.id === cur.libId);
          if (d) { d.lastPage = lastPage; d.pageCount = st.pageCount || d.pageCount; d.updatedAt = Date.now(); d.marks = st.marks || 0; }
        }
      }
      if (doNotes) await this.vault.kvSet('notes', { html: this.c.notesGet(), at: Date.now() });
      // v1.8: general "សួរ AI" conversations (not tied to a document) are kept next to the notes, encrypted the same way
      if (doChats) await this.vault.kvSet('chats', { list: this.c.chatsGet(), at: Date.now() });
      // v2.0: calendar events, encrypted with the same key
      if (doCal) { const cal = this.c.calGet(); if (cal) await this.vault.kvSet('calendar', cal); }
      this.retry = 0;
      this._setStatus('saved');
      return true;
    } catch (e) {
      if (doDoc) this.dirty = true;
      if (doNotes) this.notesDirty = true;
      if (doChats) this.chatsDirty = true;
      if (doCal) this.calDirty = true;
      this._fail(e);
      // keep trying: the work stays in memory and is retried, the indicator stays red until it succeeds
      this.retry = Math.min(60000, (this.retry || 4000) * 2);
      this._schedule(this.retry);
      return false;
    }
  }

  _why(e) {
    const code = e instanceof VaultError ? e.code : 'storage';
    return t({ quota: 'saveFailQuota', locked: 'saveFailLocked' }[code] || 'saveFailStorage');
  }
  _fail(e) {
    const first = this.status !== 'failed';
    this.failReason = this._why(e);
    this._setStatus('failed');
    if (first) this.c.toast(`${t('saveFailed')} — ${this.failReason}`, 7000);
  }

  _setStatus(s) {
    this.status = s;
    this.savedAt = s === 'saved' ? Date.now() : this.savedAt;
    if (s === 'saved' && this.c.saved) this.c.saved();       // v2.1: sync a little later
    const chip = $('save-chip'), cur = this.c.currentDoc();
    const inDoc = !!cur;
    let show = inDoc || s === 'failed' || (s === 'saving' && this.notesDirty);
    let state = s, text = '';
    if (inDoc && !cur.libId && s !== 'failed') { state = 'unsaved'; text = t(this.exists ? 'saveNotSaved' : 'saveOff'); }
    else if (s === 'saving') text = t('saving');
    else if (s === 'saved') text = t('saved');
    else if (s === 'failed') text = t('saveFailed');
    else show = show && false;
    chip.hidden = !show || !text;
    chip.dataset.state = state;
    $('save-text').textContent = text;
    chip.querySelector('use').setAttribute('href', state === 'saved' ? '#i-check' : state === 'saving' ? '#i-sync' : '#i-warn');
    const ns = $('notes-status');
    if (ns && this.active) { ns.textContent = s === 'failed' ? `${t('saveFailed')} — ${this.failReason}` : s === 'saving' ? t('saving') : t('notesSavedVault'); ns.dataset.state = s; }
  }
  /** Re-evaluate the indicator after a document was opened / closed. */
  updateIndicator() { this._setStatus(this.status === 'idle' && this.active ? 'saved' : this.status); }

  // ------------------------------------------------------------------ notes
  async _loadNotes() {
    try {
      const saved = await this.vault.kvGet('notes');
      const cur = this.c.notesGet();
      if (saved && saved.html && !cur.trim()) this.c.notesSet(saved.html);
      else if (cur.trim() && (!saved || saved.html !== cur)) this.notesDirty = true;   // typed before unlocking: keep and save
      // one-time migration of notes saved unencrypted by v1.3/v1.4
      const old = localStorage.getItem('mas.notes.saved.v1');
      if (old) { try { const o = JSON.parse(old); if (o.html && !this.c.notesGet().trim()) { this.c.notesSet(o.html); this.notesDirty = true; } } catch (_) { /* ignore */ } localStorage.removeItem('mas.notes.saved.v1'); }
      if (this.notesDirty) this._schedule(200);
    } catch (_) { /* notes stay in memory */ }
    try {
      if (this.c.chatsSet) { const ch = await this.vault.kvGet('chats'); if (this.c.chatsSet(ch && Array.isArray(ch.list) ? ch.list : [])) { this.chatsDirty = true; this._schedule(200); } }
    } catch (_) { /* conversations stay in memory */ }
    try {
      if (this.c.calSet) this.c.calSet(await this.vault.kvGet('calendar'));
    } catch (_) { if (this.c.calSet) this.c.calSet(null, true); }   // unreadable: shown as an error, never overwritten
    this._setStatus(this.status === 'idle' ? 'saved' : this.status);
  }

  // ------------------------------------------------------------------ list + home screen
  async refresh() {
    // v2.1: refreshes can overlap (sync + user action); only the newest result is shown, never an older one
    const my = (this._refreshSeq = (this._refreshSeq || 0) + 1);
    if (this.active) {
      try {
        const docs = await this.vault.listDocs();
        if (my !== this._refreshSeq) return;
        this.docs = docs.sort((a, b) => (b.openedAt || b.updatedAt || 0) - (a.openedAt || a.updatedAt || 0));
        ls.set('lib.count', this.docs.length);
      } catch (_) { this.docs = []; }
    } else this.docs = [];
    this.render();
  }

  folders() { return [...new Set(this.docs.map((d) => d.folder).filter(Boolean))].sort(); }

  render() {
    const on = this.active;
    $('lib').hidden = !on;
    $('lib-consent').hidden = on || this.exists || !this.supported;
    $('empty-help').hidden = on;
    // Browser cleared the stored data (eviction / "clear site data"): tell the user plainly.
    const warn = $('lib-warn');
    const lost = this.supported && !this.exists && ls.get('lib.on', false) && ls.get('lib.count', 0) > 0;
    warn.hidden = !lost;
    if (lost) warn.innerHTML = `<b>${esc(t('libLostTitle'))}</b><br>${esc(t('libLostBody', { n: num(ls.get('lib.count', 0)) }))} <button type="button" class="link-btn" id="lib-lost-restore">${esc(t('backupRestore'))}</button> · <button type="button" class="link-btn" id="lib-lost-dismiss">${esc(t('ok'))}</button>`;
    // Saved documents exist but could not be unlocked (password changed elsewhere and the old one not entered yet).
    if (!lost && this.exists && !on) {
      warn.hidden = false;
      warn.innerHTML = `<b>${esc(t('libLockedTitle'))}</b><br>${esc(t('libLockedBody'))} <button type="button" class="link-btn" id="lib-relock">${esc(t('libLockedBtn'))}</button>`;
    }
    this._renderStatus();
    if (!on) return;
    const folders = this.folders();
    const chips = [['all', t('libAll')], ['fav', '★ ' + t('libFav')], ...folders.map((f) => ['f:' + f, f])];
    if (!chips.some((c) => c[0] === this.filter.chip)) this.filter.chip = 'all';
    $('lib-chips').innerHTML = chips.length > 2 || this.docs.some((d) => d.fav) ? chips.map(([k, label]) => `<button type="button" class="chip${this.filter.chip === k ? ' on' : ''}" data-chip="${esc(k)}">${esc(label)}</button>`).join('') : '';
    const q = this.filter.q.trim().toLowerCase();
    const list = this.docs.filter((d) => (!q || (d.title || d.name || '').toLowerCase().includes(q)) &&
      (this.filter.chip === 'all' || (this.filter.chip === 'fav' && d.fav) || this.filter.chip === 'f:' + d.folder));
    $('lib-search').hidden = this.docs.length < 4 && !q;
    $('lib-empty').hidden = this.docs.length > 0;
    const curId = (this.c.currentDoc() || {}).libId;
    // v1.9: grid (cards) or compact list, remembered on this device
    const view = ls.get('lib.view', 'grid') === 'list' ? 'list' : 'grid';
    $('lib-list').classList.toggle('grid', view === 'grid');
    $('lib-list').classList.toggle('list', view === 'list');
    const lv = $('lib-view');
    if (lv) { lv.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === view))); lv.hidden = this.docs.length < 2; }
    this._renderContinue();
    $('lib-list').innerHTML = list.map((d) => {
      const pages = d.pageCount ? (d.lastPage > 0 ? t('libContinue', { p: num(d.lastPage + 1), n: num(d.pageCount) }) : t('nPages', { n: num(d.pageCount) })) : '';
      const meta = [d.remote ? '☁ ' + t('syncCloud') : '', pages, fmtDate(d.updatedAt || d.createdAt || 0), d.folder ? '📁 ' + d.folder : ''].filter(Boolean).map(esc).join(' · ');
      return `<li class="lib-item${d.id === curId ? ' current' : ''}" data-id="${esc(d.id)}">
        <button type="button" class="lib-open" data-a="open"><span class="lib-thumb" aria-hidden="true"><i></i><i></i><i></i><i></i><svg class="lib-ico"><use href="#${d.scan ? 'i-scan' : d.kind === 'image' ? 'i-image' : 'i-doc'}"/></svg><span class="lib-type t-${typeOf(d).k}">${esc(typeOf(d).label)}</span></span>
          <span class="lib-main"><b>${esc(d.title || d.name || '?')}</b><small>${meta}</small></span></button>
        <button type="button" class="lib-star${d.fav ? ' on' : ''}" data-a="fav" aria-label="${esc(t('libFav'))}" aria-pressed="${d.fav ? 'true' : 'false'}"><svg><use href="#i-star"/></svg></button>
        <button type="button" class="lib-more" data-a="more" aria-label="${esc(t('libMore'))}"><svg><use href="#i-more"/></svg></button></li>`;
    }).join('') || (this.docs.length ? `<li class="lib-none muted">${esc(t('libNoMatch'))}</li>` : '');
  }

  /** v1.9 home: the most recently used document, ready to continue (no AI, nothing loaded until tapped). */
  _renderContinue() {
    const el = $('home-continue');
    if (!el) return;
    const curId = (this.c.currentDoc() || {}).libId;
    const d = this.docs.filter((x) => x.id !== curId).sort((a, b) => (b.openedAt || b.updatedAt || 0) - (a.openedAt || a.updatedAt || 0))[0];
    if ($('home-secure')) $('home-secure').hidden = !this.active;
    if (!this.active || !d || this.docs.length < 1) { el.hidden = true; el.innerHTML = ''; return; }
    const pct = d.pageCount ? Math.round(((d.lastPage || 0) + 1) / d.pageCount * 100) : 0;
    const where = d.pageCount ? (d.lastPage > 0 ? t('libContinue', { p: num(d.lastPage + 1), n: num(d.pageCount) }) : t('nPages', { n: num(d.pageCount) })) : '';
    el.hidden = false;
    el.dataset.id = d.id;
    el.innerHTML = `<span class="hc-page" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><span class="lib-type t-${typeOf(d).k}">${esc(typeOf(d).label)}</span></span>
      <span class="hc-main"><small>${esc(t('continueReading'))}</small><b>${esc(d.title || d.name || '?')}</b><small>${esc([where, fmtDate(d.updatedAt || d.createdAt || 0)].filter(Boolean).join(' · '))}</small>
      ${pct ? `<span class="hc-bar"><span style="width:${Math.min(100, pct)}%"></span></span>` : ''}</span>
      <button type="button" class="btn-primary hc-open" data-a="open">${esc(t('continueOpen'))}</button>`;
  }

  async _renderStatus() {
    const el = $('lib-status');
    if (!el) return;
    $('btn-backup').disabled = $('btn-lib-disable').disabled = !this.active;
    $('btn-restore').disabled = !this.supported;
    if (!this.supported) { el.textContent = t('libUnsupported'); return; }
    if (!this.exists) { el.textContent = t('libOffStatus'); return; }
    if (!this.active) { el.textContent = t('libLockedStatus'); return; }
    const e = await this.vault.estimate(), p = await this.vault.persisted();
    const used = this.docs.reduce((a, d) => a + (d.size || 0), 0);
    el.textContent = t('libStatus', { n: num(this.docs.length), used: fmtSize(used), free: e.quota ? fmtSize(Math.max(0, e.quota - e.usage)) : '?' }) + ' ' + t(p ? 'libPersistYes' : 'libPersistNo');
    $('lib-foot').textContent = t('libFoot', { n: num(this.docs.length), used: fmtSize(used) });
  }

  // ------------------------------------------------------------------ opening
  async open(id) {
    if (!this.active) return false;
    const cur = this.c.currentDoc();
    if (cur && cur.libId === id) { this.c.showDoc(); return true; }
    await this.flush();
    this.c.busy(true, t('libOpening'));
    try {
      // v2.1: a document that arrived from another device is downloaded (and checked) the first time it is opened
      const meta = await this.vault.getDoc(id);
      if (meta && meta.remote) {
        if (!this.c.download) throw Object.assign(new Error('missing'), { code: 'missing' });
        try { await this.c.download(id); } catch (e) {
          if (e && e.code === 'offline') { this.c.busy(false); await this.c.dialog({ title: t('openFailed'), html: `<p>${esc(t('syncNeedNet'))}</p>`, cancel: null }); return false; }
          throw e;
        }
        this.c.busy(true, t('libOpening'));
      }
      const { doc, files } = await this.vault.loadFiles(id);
      const state = await this.vault.loadState(id);
      const ok = await this.c.openStored(doc, files, state);
      if (ok) {
        // v1.9: recording "last opened" is bookkeeping only. If that write fails (e.g. storage full), the
        // document is already open and intact: keep it open and let the normal save path report the problem.
        try {
          const d = await this.vault.updateDoc(id, { openedAt: Date.now(), updatedAt: false });
          this._refreshSeq = (this._refreshSeq || 0) + 1; const i = this.docs.findIndex((x) => x.id === id); if (i >= 0) { this.docs.splice(i, 1); this.docs.unshift(d); }
          this._setStatus('saved');
        } catch (_) { /* not fatal: the next save retries and shows its own status */ }
      }
      return ok;
    } catch (e) {
      await this.c.dialog({ title: t('openFailed'), html: `<p>${esc(t(e && e.code === 'decrypt' ? 'libDamaged' : 'libOpenFailed'))}</p>`, cancel: null });
      return false;
    } finally { this.c.busy(false); }
  }

  async _menu(id) {
    const d = this.docs.find((x) => x.id === id);
    if (!d) return;
    const a = await this.c.actionSheet(d.title || d.name, [
      ['open', t('libOpen')], ...(this.c.readSchedule ? [['sched', t('libSched')]] : []), ['rename', t('libRename')], ['folder', t('libMove')],
      ['fav', t(d.fav ? 'libUnfav' : 'libFavAdd')], ['export', t('libExport')], ['delete', t('libDelete'), 'danger'],
    ], `${t('libCreated')} ${fmtDate(d.createdAt || 0)} · ${t('libModified')} ${fmtDate(d.updatedAt || 0)} · ${fmtSize(d.size || 0)}`);
    if (a === 'open') return this.open(id);
    if (a === 'sched') { if (await this.open(id)) this.c.readSchedule(); return; }
    if (a === 'fav') return this._patch(id, { fav: !d.fav });
    if (a === 'rename') {
      const r = await this.c.dialog({ title: t('libRename'), ok: t('save'), input: { type: 'text', value: d.title || d.name } });
      const v = r.ok ? r.value.trim().slice(0, 120) : '';
      if (v) { await this._patch(id, { title: v }); const cur = this.c.currentDoc(); if (cur && cur.libId === id) cur.title = v; }
    }
    if (a === 'folder') {
      const fs = this.folders();
      const r = await this.c.dialog({ title: t('libMove'), html: `<p>${esc(t('libFolderHelp'))}</p>${fs.length ? `<p class="chips">${fs.map((f) => `<button type="button" class="chip" data-fill="${esc(f)}">${esc(f)}</button>`).join('')}</p>` : ''}`, ok: t('save'), input: { type: 'text', value: d.folder || '', placeholder: t('libFolderName') } });
      if (r.ok) await this._patch(id, { folder: r.value.trim().slice(0, 60) });
    }
    if (a === 'export') return this.exportDoc(id);
    if (a === 'delete') {
      const r = await this.c.dialog({ title: t('libDelete'), html: `<p>${esc(t('libDeleteBody', { name: d.title || d.name }))}</p>`, ok: t('libDeleteOk'), danger: true });
      if (!r.ok) return;
      try {
        await this.vault.deleteDoc(id);
        const cur = this.c.currentDoc();
        if (cur && cur.libId === id) { cur.libId = null; this.dirty = false; this.c.goHome(true); }
        this.docs = this.docs.filter((x) => x.id !== id);
        ls.set('lib.count', this.docs.length);
        this.render();
        if (this.c.saved) this.c.saved();
        this.c.toast(t('libDeleted'));
      } catch (e) { this.c.toast(`${t('saveFailed')} — ${this._why(e)}`, 6000); }
    }
  }

  async _patch(id, patch) {
    try {
      const d = await this.vault.updateDoc(id, { ...patch, updatedAt: false });
      this._refreshSeq = (this._refreshSeq || 0) + 1; const i = this.docs.findIndex((x) => x.id === id); if (i >= 0) this.docs[i] = d;
      this.render();
      if (this.c.saved) this.c.saved();
    } catch (e) { this.c.toast(`${t('saveFailed')} — ${this._why(e)}`, 6000); }
  }

  /** Save the original file(s) of a document back to the device's Downloads. */
  async exportDoc(id) {
    try {
      const { doc, files } = await this.vault.loadFiles(id);
      const outs = files.filter((f) => f.role !== 'src');
      if (doc.scan || outs.length > 1) {
        // scans / photo documents: one PDF built on the device
        const { makePdf } = await import('./scanproc.js');
        const pages = [];
        for (const f of outs) { const bmp = await createImageBitmap(f.blob); pages.push({ jpeg: new Uint8Array(await (await toJpeg(bmp, f.blob)).arrayBuffer()), w: bmp.width, h: bmp.height }); bmp.close && bmp.close(); }
        await saveFile(new Blob([makePdf(pages)], { type: 'application/pdf' }), safeName(doc.title || 'scan') + '.pdf');
      } else await saveFile(outs[0].blob, safeName(outs[0].name || doc.name));
      this.c.toast(t('libExported'));
    } catch (_) { this.c.toast(t('libExportFailed'), 5000); }
  }

  // ------------------------------------------------------------------ backup / restore
  async backup() {
    if (!this.active) return;
    await this.flush();
    this.c.busy(true, t('backupMaking'));
    try {
      const blob = await this.vault.exportBackup();
      const d = new Date();
      await saveFile(blob, `meeting-assistant-backup-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.masbackup`);
      ls.set('lib.backupAt', Date.now());
      this.c.busy(false);
      await this.c.dialog({ title: t('backupMake'), html: `<p>${esc(t('backupDone', { size: fmtSize(blob.size) }))}</p>`, cancel: null });
      return true;
    } catch (e) {
      this.c.busy(false);
      await this.c.dialog({ title: t('backupMake'), html: `<p>${esc(t('backupFailed'))}</p>`, cancel: null });
      return false;
    }
  }

  async restore(file) {
    if (!file) return;
    if (!this.active) { if (!(await this.enable())) return; }
    let info;
    try { info = await Vault.readBackup(file); } catch (_) { await this.c.dialog({ title: t('backupRestore'), html: `<p>${esc(t('backupBad'))}</p>`, cancel: null }); return; }
    const n = info.header.records.filter((r) => r.s === 'docs').length;
    const r = await this.c.dialog({ title: t('backupRestore'), html: `<p>${esc(t('backupRestoreBody', { n: num(n), date: fmtDate(info.header.createdAt) }))}</p>`, ok: t('backupRestoreOk'), input: { type: 'password', placeholder: t('password') } });
    if (!r.ok || !r.value) return;
    this.c.busy(true, t('backupRestoring'));
    try {
      const res = await this.vault.importBackup(file, r.value);
      await this._loadNotes();
      await this.refresh();
      this.c.busy(false);
      await this.c.dialog({ title: t('backupRestore'), html: `<p>${esc(t('backupRestored', { a: num(res.added + res.updated), s: num(res.skipped) }))}</p>`, cancel: null });
    } catch (e) {
      this.c.busy(false);
      await this.c.dialog({ title: t('backupRestore'), html: `<p>${esc(t(e && e.code === 'bad_password' ? 'backupBadPw' : e && e.code === 'quota' ? 'saveFailQuota' : 'backupBad'))}</p>`, cancel: null });
    }
  }

  // ------------------------------------------------------------------ events
  _bind() {
    $('lib-enable').addEventListener('click', () => this.enable());
    $('lib-search').addEventListener('input', (e) => { this.filter.q = e.target.value; this.render(); });
    $('lib-chips').addEventListener('click', (e) => { const b = e.target.closest('[data-chip]'); if (b) { this.filter.chip = b.dataset.chip; this.render(); } });
    $('lib-list').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-a]'); if (!b) return;
      const id = b.closest('.lib-item').dataset.id;
      if (b.dataset.a === 'open') this.open(id);
      else if (b.dataset.a === 'fav') { const d = this.docs.find((x) => x.id === id); if (d) this._patch(id, { fav: !d.fav }); } else this._menu(id);
    });
    $('lib-view')?.addEventListener('click', (e) => { const b = e.target.closest('button[data-v]'); if (b) { ls.set('lib.view', b.dataset.v); this.render(); } });
    $('home-continue')?.addEventListener('click', (e) => { if (e.target.closest('[data-a="open"], .hc-page, .hc-main')) this.open($('home-continue').dataset.id); });
    $('lib-warn').addEventListener('click', (e) => {
      if (e.target.id === 'lib-relock' && this.c.relock) this.c.relock();
      if (e.target.id === 'lib-lost-restore') $('restore-input').click();
      if (e.target.id === 'lib-lost-dismiss') { ls.set('lib.count', 0); ls.set('lib.on', false); this.render(); }
    });
    $('btn-backup').addEventListener('click', () => this.backup());
    $('btn-restore').addEventListener('click', () => $('restore-input').click());
    $('restore-input').addEventListener('change', (e) => { const f = e.target.files[0]; e.target.value = ''; this.restore(f); });
    $('btn-lib-disable').addEventListener('click', () => this.disable());
    $('save-chip').addEventListener('click', async () => {
      const cur = this.c.currentDoc();
      if (this.status === 'failed') { this.c.toast(`${t('saveFailed')} — ${this.failReason}`, 6000); this.flush(); return; }
      if (cur && !cur.libId) {
        if (!this.exists) { await this.enable(); return; }
        if (this.active && this.c.saveCurrent) { await this.c.saveCurrent(); return; }
      }
      this.c.toast(this.status === 'saving' ? t('saving') : t('savedDetail'));
    });
    // Write immediately when the app goes to the background or is being closed.
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') this.flush(); });
    window.addEventListener('pagehide', () => { this.flush(); });
    // fill the folder field from a suggestion chip in the dialog
    $('dialog-body').addEventListener('click', (e) => { const b = e.target.closest('[data-fill]'); if (b) { $('dialog-input').value = b.dataset.fill; } });
  }
}

function safeName(s) { return String(s).replace(/[\\/:*?"<>|]/g, '_').replace(/[\x00-\x1f]/g, '').slice(0, 100) || 'document'; }
async function toJpeg(bmp, blob) {
  if (blob.type === 'image/jpeg') return blob;
  const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
  const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(bmp, 0, 0);
  return new Promise((res) => c.toBlob(res, 'image/jpeg', 0.9));
}
