// Private document library "ឯកសាររបស់ខ្ញុំ" (v1.5): home screen, saving documents to the
// encrypted on-device vault, autosave of the working state, restore, backup.
// The save indicator shows "saved" ONLY after the vault transaction has committed.
import { Vault, VaultError, isSupported } from './vault.js';
import { saveFile } from './scanner.js';
import { t, num } from './i18n.js';
import * as M from './docmeta.js';
import * as DI from './docintel.js';
import * as W from './workcore.js';
import * as AB from './autobackup.js';
import * as F from './foldercore.js';
import { Explorer } from './libexplorer.js';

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
// Characters of readable text kept per document (encrypted, this device). 40 000 until v2.2; raised for v2.3 so
// long laws and reports are searchable past their first pages.
const TEXT_MAX = 400000;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ls = {
  get(k, d) { try { const v = localStorage.getItem('mas.' + k); return v == null ? d : JSON.parse(v); } catch (_) { return d; } },
  set(k, v) { try { localStorage.setItem('mas.' + k, JSON.stringify(v)); } catch (_) { /* ignore */ } },
};
const fmtSize = (b) => (b >= 1048576 ? (b / 1048576).toFixed(b >= 10485760 ? 0 : 1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB');
const fmtMonth = (ms, utc) => { const d = new Date(ms); return `${String((utc ? d.getUTCMonth() : d.getMonth()) + 1).padStart(2, '0')}/${utc ? d.getUTCFullYear() : d.getFullYear()}`; };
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
    this.docs = [];             // what the list shows: not in the recycle bin, current version of each chain
    this.all = [];              // every stored document (v2.2)
    this._grams = new Map();    // id → text fingerprint (memory only)
    this.filter = { q: '', chip: 'all' };
    this.status = 'idle';        // idle | saving | saved | failed
    this.dirty = false; this.notesDirty = false;
    this.saving = null;          // promise of the running save
    this.timer = 0; this.retry = 0;
    this.failReason = '';
    // v3.4.1 folders: records (colour, icon, favourite, pin; empty folders) — synced and device-only; open folder
    this.fdata = F.normData(null); this.flocal = F.normData(null);
    this.cwd = '';
    this.pendingFolder = null;   // {path, at}: "upload here" — the next document added goes into this folder
    this._newIds = new Set();    // documents added in this session, waiting for their text (folder suggestion)
    this._bind();
    this.x = new Explorer(this, c);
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
    await this.loadFolders();
    await this.refresh();
    if (this.c.onUnlocked) this.c.onUnlocked();
    this.renderBackupUI();
    clearTimeout(this._bkT); this._bkT = setTimeout(() => this.autoCheck(), 5000);   // v3.2: after the screen has settled
  }
  touch() { if (this.active) this.vault.touchCache(); }

  /** Lock: write everything first, then drop the key. Saved data stays (encrypted). */
  async lock() {
    await this.flush();
    if (this.c.onLocked) this.c.onLocked();
    if (this.vault) { this.vault.lock(); await this.vault.clearCache(); }
    this.prepared = null;
    this.fdata = F.normData(null); this.flocal = F.normData(null); this.cwd = '';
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
    this.docs = []; this.all = [];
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
  async addDocument(meta, files, opts = {}) {
    if (!this.active) return null;
    this._setStatus('saving');
    try {
      // v2.2: keep the original file name; a hash of the main file finds exact duplicates (computed on this device)
      let sha = '';
      try { if (files[0] && files[0].data) sha = await DI.blobSha256(files[0].data); } catch (_) { /* optional */ }
      const dup = sha ? this.all.find((x) => x.sha256 === sha && !M.inBin(x)) : null;
      const pf = this.pendingFolder;
      if (pf && Date.now() - pf.at < 10 * 60000 && !opts.quiet && !meta.folder) {
        meta = { ...meta, folder: pf.path };
        const node = F.buildTree(this.docs, this.fdata, this.flocal).get(pf.path);
        if (node && node.local && !['confidential', 'restricted'].includes(meta.classification || 'normal')) meta.classification = 'confidential';
      }
      this.pendingFolder = null;
      const d = await this.vault.addDoc({ ...meta, origName: meta.origName || meta.name || '', ...(sha ? { sha256: sha } : {}) }, files);
      if (dup && !opts.quiet) setTimeout(() => this.c.toast(t('libDuplicate', { name: dup.title || dup.name }), 6000), 600);
      this._replace(d);
      if (!opts.quiet && !d.folder) this._newIds.add(d.id);
      ls.set('lib.count', this.docs.length);
      this._setStatus('saved');
      if (!opts.quiet) this.render();
      return d.id;
    } catch (e) {
      this._fail(e);
      if (opts.quiet) throw e;          // the import lists the error (and stops when the device is full)
      return null;
    }
  }

  async replaceFiles(id, files, patch) {
    if (!this.active) return false;
    this._setStatus('saving');
    try {
      const d = await this.vault.replaceFiles(id, files, patch);
      this._replace(d);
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
        this._setAll(docs);
      } catch (_) { this._setAll([]); }
    } else this._setAll([]);
    this.render();
  }

  /** v2.2: keep every document; the list shows the current versions outside the recycle bin. */
  _setAll(docs) {
    this.all = docs;
    this.docs = M.visible(docs).sort((a, b) => (b.openedAt || b.updatedAt || 0) - (a.openedAt || a.updatedAt || 0));
    ls.set('lib.count', this.docs.length);
  }
  _replace(d) {
    this._refreshSeq = (this._refreshSeq || 0) + 1;
    const i = this.all.findIndex((x) => x.id === d.id);
    if (i >= 0) this.all[i] = d; else this.all.push(d);
    this._setAll(this.all);
  }

  folders() { return M.allFolders(this.docs); }

  // ------------------------------------------------------------------ v3.4.1 folder records
  /** 'folders' syncs with the account (names, places, colours, favourites); 'folders:local' never leaves this device. */
  async loadFolders() {
    try { this.fdata = F.normData(await this.vault.kvGet('folders')); } catch (_) { this.fdata = F.normData(null); }
    try { this.flocal = F.normData(await this.vault.kvGet('folders:local')); } catch (_) { this.flocal = F.normData(null); }
    // v3.4.2 (owner decision: everything syncs): folders kept "on this device only" by v3.4.1 join the synced folder
    // records once — same names, colours and icons; nothing is moved or renamed. The local record is then emptied.
    const loc = Object.entries(this.flocal.items || {});
    if (loc.length) {
      const have = new Set(Object.values(this.fdata.items || {}).map((r) => r.path));
      for (const [id, r] of loc) if (!have.has(r.path)) this.fdata.items[id] = { ...r, modified: Date.now() };
      this.flocal = F.normData(null);
      try { await this.vault.kvSet('folders', this.fdata); await this.vault.kvSet('folders:local', this.flocal); if (this.c.saved) this.c.saved(); } catch (_) { /* tried again next time */ }
    }
  }
  async saveFolders(which = 'synced') {
    if (!this.active) return;
    try {
      if (which === 'local') await this.vault.kvSet('folders:local', this.flocal);
      else { await this.vault.kvSet('folders', this.fdata); if (this.c.saved) this.c.saved(); }
    } catch (e) { this.c.toast(`${t('saveFailed')} — ${this._why(e)}`, 6000); }
    this.render();
  }
  /** Folder records arrived from another device (sync). */
  setFolders(v) { this.fdata = F.normData(v); this.render(); }
  /** Several document changes, one refresh: [[id, patch], …]. */
  async patchMany(list) {
    let failed = 0;
    for (const [id, patch] of list) {
      try { this._replace(await this.vault.updateDoc(id, { ...patch, updatedAt: false })); } catch (_) { failed++; }
    }
    this.render();
    if (list.length && this.c.saved) this.c.saved();
    if (failed) this.c.toast(`${t('saveFailed')} (${num(failed)})`, 6000);
    return list.length - failed;
  }
  /** Ask the explorer to open a folder (Knowledge Centre, calendar). */
  openFolder(path) { const el = $('lib'); this.x.go(M.normFolder(path)); if (el) el.scrollIntoView({ block: 'start' }); }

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
    if (!on) { if (this.x) this.x.render(); return; }
    // v2.2: nested folders — top-level chips, then the open folder's path and its sub-folders; recycle bin
    // v3.4.1: folders are browsed in the explorer above the list (libexplorer.js), no longer as chips
    const chips = [['all', t('libAll')], ['fav', '★ ' + t('libFav')]];
    // v2.2: recently viewed and timeline views
    if (this.docs.some((d) => (d.openedAt || d.lastOpenedAt || 0) > 0)) chips.splice(2, 0, ['recent', '🕘 ' + t('libRecent')]);
    if (this.docs.length >= 2) chips.splice(this.docs.some((d) => (d.openedAt || d.lastOpenedAt || 0) > 0) ? 3 : 2, 0, ['time', '📅 ' + t('libTimeline')]);
    // v3.5.1 (owner request): one library — documents not yet downloaded to this device look like every other one
    // (they download when opened; "Keep on this device" stays in each document's menu)
    const binned = this.all.filter(M.inBin);
    if (binned.length) chips.push(['bin', '🗑 ' + t('libBin') + ' (' + num(binned.length) + ')']);
    if (!chips.some((c) => c[0] === this.filter.chip)) this.filter.chip = 'all';
    { const kb = $('btn-keep-all'), rem = this.docs.filter((d) => d.remote).length; if (kb) { kb.hidden = !rem; kb.textContent = t('libKeepAll', { n: num(rem) }); } }   // v3.5.1: in Settings → Advanced
    $('lib-chips').innerHTML = chips.length > 2 || binned.length || this.docs.some((d) => d.fav) ? chips.map(([k, label]) => `<button type="button" class="chip${this.filter.chip === k ? ' on' : ''}" data-chip="${esc(k)}">${esc(label)}</button>`).join('') : '';
    const q = this.filter.q.trim();
    const inBinView = this.filter.chip === 'bin';
    const fq = { fav: this.filter.chip === 'fav' };
    const hits = this._textHits && this._textHits.q === q ? this._textHits.hits : null;   // v2.2: found in the document's text
    let list = inBinView ? binned.filter((d) => M.matches(d, { q })).sort((a, b) => b.binnedAt - a.binnedAt)
      : this.docs.filter((d) => M.matches(d, { q, ...fq }) || (hits && hits.has(d.id) && M.matches(d, fq)));
    // v3.4.1: browsing (no search, "all"): the open folder's own documents — the top level shows documents in no folder
    const browsing = this.filter.chip === 'all' && !q && !this.adv;
    if (browsing) {
      list = list.filter((d) => M.normFolder(d.folder) === this.cwd);
      const so = ls.get('lib.fsort', 'name');
      if (so === 'name') { const col = new Intl.Collator(['km', 'en'], { numeric: true, sensitivity: 'base' }); list.sort((a, b) => col.compare(a.title || a.name || '', b.title || b.name || '')); }
      else if (so === 'created') list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      else if (so === 'modified') list.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    }
    // v2.4: advanced search (several fields combined) narrows whatever is shown
    const adv = this.adv && !inBinView ? this.adv.hits : null;
    if (adv) list = list.filter((d) => adv.has(d.id));
    const av = $('lib-adv');
    if (av) { av.hidden = this.docs.length < 4 && !this.adv; const on = $('lib-adv-on'); on.hidden = !this.adv; on.innerHTML = this.adv ? `${esc(t('advOn', { n: num(this.adv.hits.size) }))} <button type="button" class="link-btn" id="lib-adv-clear">${esc(t('advClear'))}</button>` : ''; }
    const chip = this.filter.chip;
    const tl = new Map();          // timeline view: id → {at, kind, revised}
    if (chip === 'recent') { const keep = new Set(list.map((d) => d.id)); list = M.recent(this.docs, 30).filter((d) => keep.has(d.id)); }
    else if (chip === 'cloud') list = list.filter((d) => d.remote);
    else if (chip === 'time') {
      const keep = new Map(list.map((d) => [d.id, d]));
      const entries = M.timeline(this.docs).filter((e) => keep.has(e.id)).reverse();   // newest first
      for (const e of entries) tl.set(e.id, e);
      list = entries.map((e) => keep.get(e.id));
    }
    if (q && !inBinView && (!this._textHits || this._textHits.q !== q)) this._searchText(q);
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
    let lastMonth = '';
    // v3.5: a large central library renders 200 at a time (the rest one tap away), so the list stays fast
    const lim = this._lim || 200, hidden = Math.max(0, list.length - lim);
    if (hidden) list = list.slice(0, lim);
    $('lib-list').innerHTML = (chip === 'cloud' && list.length ? `<li class="lib-none"><button type="button" class="btn-secondary" id="lib-keep-all">${esc(t('libKeepAll', { n: num(list.length) }))}</button></li>` : '') + list.map((d) => {
      let head = '';
      const e = tl.get(d.id);
      if (e) {   // timeline: a heading per month; each entry says WHICH date it is ordered by
        const dt = new Date(e.at);
        const month = e.kind === 'doc' ? `${dt.getUTCFullYear()}-${dt.getUTCMonth()}` : `${dt.getFullYear()}-${dt.getMonth()}`;
        if (month !== lastMonth) { lastMonth = month; head = `<li class="lib-month">${esc(fmtMonth(e.at, e.kind === 'doc'))}</li>`; }
      }
      const pages = d.pageCount ? (d.lastPage > 0 ? t('libContinue', { p: num(d.lastPage + 1), n: num(d.pageCount) }) : t('nPages', { n: num(d.pageCount) })) : '';
      const when = e ? [e.kind === 'doc' ? t('libTlDocDate', { d: d.docDate }) : t('libTlAdded', { d: fmtDate(e.added) }), e.kind === 'doc' ? t('libTlAdded', { d: fmtDate(e.added) }) : '', e.revised ? t('libTlRevised', { d: fmtDate(e.revised) }) : '']
        : chip === 'recent' ? [t('libOpenedOn', { d: fmtDate(Math.max(d.openedAt || 0, d.lastOpenedAt || 0)) })]
        : [fmtDate(d.updatedAt || d.createdAt || 0)];
      const meta = [inBinView ? t('libBinnedOn', { d: fmtDate(d.binnedAt) }) : pages, ...when, d.folder ? '📁 ' + d.folder : ''].filter(Boolean).map(esc).join(' · ')
        + (hits && hits.has(d.id) && !M.matches(d, { q }) ? ` <span class="lib-badge lib-intext">${esc(t('libInText'))}</span>` : '')
        + (adv && adv.get(d.id) && adv.get(d.id).length ? ` <span class="lib-badge lib-intext">${esc(t('advFoundIn', { where: adv.get(d.id).map((k) => t('advF_' + k)).join(', ') }))}</span>` : '')
        + (d.versions > 1 ? ` <span class="lib-badge">${esc(t('libVersionsN', { n: num(d.versions) }))}</span>` : '')
        + (d.status ? ` <span class="lib-badge st-${esc(d.status)}">${esc(t('st_' + d.status))}</span>` : '')
        + (d.classification && d.classification !== 'normal' ? ` <span class="lib-badge cl-${esc(d.classification)}">${esc(t('cl_' + d.classification))}</span>` : '')
        + (d.tags && d.tags.length ? ` <span class="lib-tags">${d.tags.slice(0, 3).map((x) => esc('#' + x.replace(/^#/, ''))).join(' ')}</span>` : '');
      return `${head}<li class="lib-item${d.id === curId ? ' current' : ''}" data-id="${esc(d.id)}">
        <button type="button" class="lib-open" data-a="open"><span class="lib-thumb" aria-hidden="true"><i></i><i></i><i></i><i></i><svg class="lib-ico"><use href="#${d.scan ? 'i-scan' : d.kind === 'image' ? 'i-image' : 'i-doc'}"/></svg><span class="lib-type t-${typeOf(d).k}">${esc(typeOf(d).label)}</span></span>
          <span class="lib-main"><b>${esc(d.title || d.name || '?')}</b><small>${meta}</small></span></button>
        <button type="button" class="lib-star${d.fav ? ' on' : ''}" data-a="fav" aria-label="${esc(t('libFav'))}" aria-pressed="${d.fav ? 'true' : 'false'}"><svg><use href="#i-star"/></svg></button>
        <button type="button" class="lib-more" data-a="more" aria-label="${esc(t('libMore'))}"><svg><use href="#i-more"/></svg></button></li>`;
    }).join('') + (hidden ? `<li class="lib-none"><button type="button" class="btn-secondary" id="lib-show-more">${esc(t('libShowMore', { n: num(hidden) }))}</button></li>` : '') || (this.docs.length && !browsing && !(q && !inBinView && this.c.extraSearch && this.c.extraSearch(q).length) ? `<li class="lib-none muted">${esc(t('libNoMatch'))}</li>` : '');
    // v3.1: the same words in drafts, minutes and their meeting records, and recording notes (all on this device)
    const extra = q && !inBinView && this.c.extraSearch ? this.c.extraSearch(q) : [];
    if (extra.length) {
      $('lib-list').insertAdjacentHTML('beforeend', `<li class="lib-month" id="lib-x-head">${esc(t('libInDrafts'))}</li>` + extra.map((x) => `<li class="lib-item lib-x" data-x="${esc(x.k + ':' + x.id)}"><button type="button" class="lib-open" data-a="x"><span class="lib-main"><b>${esc(x.title || '—')}</b><small>${esc(t('libWhere_' + x.where))}${x.snippet ? ' · ' + esc(x.snippet) : ''}</small></span></button></li>`).join(''));
    }
    if (this.x) this.x.render();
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
    if ($('btn-backup-check')) $('btn-backup-check').disabled = !this.supported;
    this.renderBackupUI();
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
          this._replace(d);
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
    const d = this.docs.find((x) => x.id === id) || this.all.find((x) => x.id === id);
    if (!d) return;
    if (M.inBin(d)) return this._binMenu(d);
    const a = await this.c.actionSheet(d.title || d.name, [
      ['open', t('libOpen')], ...(this.c.readSchedule ? [['sched', t('libSched')]] : []), ['details', t('libDetails')], ['suggest', t('libSuggest')], ['related', t('libRelated')], ...(this.c.fileDoc ? [['project', t('wAddToProject')], ['followup', t('wFollowUp')], ['sugtasks', t('wSugMenu')]] : []),
      ...(this.c.editCopy ? [['editcopy', t('dFromDocMenu')]] : []),
      ...(this.c.redact ? [['redact', t('rdMenu')]] : []),
      ...(d.versions > 1 ? [['versions', t('libVersions')]] : []), ['rename', t('libRename')], ['folder', t('libMove')], ['copy', t('lxCopy')], ['select', t('lxSelectMany')],
      ...(d.remote && this.c.download ? [['keep', t('libKeep')]] : []), ...(!d.remote && this.c.release && this.c.syncEnabled && this.c.syncEnabled() ? [['free', t('libFree')]] : []),
      ['fav', t(d.fav ? 'libUnfav' : 'libFavAdd')], ['export', t('libExport')], ['delete', t('libDelete'), 'danger'],
    ], `${t('libCreated')} ${fmtDate(d.createdAt || 0)} · ${t('libModified')} ${fmtDate(d.updatedAt || 0)} · ${fmtSize(d.size || 0)}`);
    if (a === 'open') return this.open(id);
    if (a === 'sched') { if (await this.open(id)) this.c.readSchedule(); return; }
    if (a === 'fav') return this._patch(id, { fav: !d.fav });
    if (a === 'details') return this.details(id);
    if (a === 'suggest') return this.suggest(id);
    if (a === 'related') return this.showRelated(id);
    if (a === 'project') return this.c.fileDoc(id);
    if (a === 'followup') return this.c.followUp(id);
    if (a === 'sugtasks') return this.c.suggestTasks(id);
    if (a === 'editcopy') return this.c.editCopy(id);
    if (a === 'redact') return this.c.redact(id);
    if (a === 'versions') return this.showVersions(id);
    if (a === 'keep') return this.keepOnDevice([id]);
    if (a === 'free') return this.freeSpace(id);
    if (a === 'rename') {
      const r = await this.c.dialog({ title: t('libRename'), ok: t('save'), input: { type: 'text', value: d.title || d.name } });
      const v = r.ok ? r.value.trim().slice(0, 120) : '';
      if (v) { await this._patch(id, { title: v }); const cur = this.c.currentDoc(); if (cur && cur.libId === id) cur.title = v; }
    }
    if (a === 'folder' || a === 'copy') {
      // v3.4.1: choose from the folder tree (suggestions first: a folder of that kind, folders of similar documents)
      const cur = M.normFolder(d.folder);
      const sim = await this.suggestFolders(id).catch(() => []);
      const cat = DI.categorize(await this._text(id), d.title || d.name).category;
      const sug = F.suggest(F.buildTree(this.docs, this.fdata, this.flocal), cat, sim, cur);
      const to = await this.x.pickFolder(t(a === 'copy' ? 'lxCopyTo' : 'lxMoveTo', { name: d.title || d.name }), { allowRoot: true, current: cur, suggest: sug });
      if (to == null) return;
      if (a === 'copy') await this.x.copyDocs([id], to); else await this.x.moveDocs([id], to);
    }
    if (a === 'select') { this.x.sel.add(id); this.x.setSelecting(true); }
    if (a === 'export') return this.exportDoc(id);
    if (a === 'delete') {
      // v2.2: to the recycle bin (on every synced device); permanent deletion is a separate, confirmed step
      const r = await this.c.dialog({ title: t('libDelete'), html: `<p>${esc(t('libBinBody', { name: d.title || d.name }))}</p>`, ok: t('libBinOk'), danger: true });
      if (!r.ok) return;
      const cur = this.c.currentDoc();
      if (cur && cur.libId === id) { await this.flush(); cur.libId = null; this.dirty = false; this.c.goHome(true); }
      await this._patch(id, { binnedAt: Date.now() });
      this.c.toast(t('libBinned'));
    }
  }

  async _binMenu(d) {
    const a = await this.c.actionSheet(d.title || d.name, [['restore', t('libRestore')], ['purge', t('libPurge'), 'danger']], (this.bkSettings().binDays ? t('libBinNoteAuto', { d: fmtDate(d.binnedAt), days: num(this.bkSettings().binDays) }) : t('libBinNote', { d: fmtDate(d.binnedAt) })));
    if (a === 'restore') { await this._patch(d.id, { binnedAt: 0 }); this.c.toast(t('libRestored')); }
    if (a === 'purge') {
      const r = await this.c.dialog({ title: t('libPurge'), html: `<p>${esc(t('libDeleteBody', { name: d.title || d.name }))}</p>`, ok: t('libDeleteOk'), danger: true });
      if (!r.ok) return;
      try {
        await this._purgeDoc(d.id);
        this.render();
        if (this.c.saved) this.c.saved();
        this.c.toast(t('libDeleted'));
      } catch (e) { this.c.toast(`${t('saveFailed')} — ${this._why(e)}`, 6000); }
    }
  }

  async _purgeDoc(id) {
    await this.vault.deleteDoc(id);
    await this.vault.kvDel('text:' + id).catch(() => {});
    this._grams.delete(id);
    this._setAll(this.all.filter((x) => x.id !== id));
  }

  // ------------------------------------------------------------------ v3.2 automatic backups and retention (opt-in)
  bkSettings() {
    return { period: ls.get('bk.period', 'off'), keep: ls.get('bk.keep', 7), binDays: ls.get('bk.binDays', 0), last: ls.get('lib.backupAt', 0) };
  }

  /** Bin retention: only items older than the chosen days AND covered by a checked backup made after they were binned. */
  async applyBinRetention(now = Date.now()) {
    const { binDays, last } = this.bkSettings();
    if (!this.active || !binDays) return { purged: 0, waiting: 0 };
    const dec = AB.binDecision(this.all, now, binDays, last);
    let purged = 0;
    for (const id of dec.purge) { try { await this._purgeDoc(id); purged++; } catch (_) { /* stays in the bin; tried again next time */ } }
    this.binWaiting = dec.waiting;
    if (purged) { this.render(); if (this.c.saved) this.c.saved(); this.c.toast(t('binAutoDone', { n: num(purged) }), 6000); }
    return { purged, waiting: dec.waiting };
  }

  /** Called after unlocking and every 30 minutes. Never interrupts: no dialog, no busy screen. */
  async autoCheck(now = Date.now()) {
    if (!this.active || this._bkRunning) return 'idle';
    await this.applyBinRetention(now);
    const { period, last } = this.bkSettings();
    if (!AB.isDue(now, last, AB.PERIODS[period] || 0)) { this._showDue(false); return 'not-due'; }
    if (this.c.quietOk && !this.c.quietOk()) return 'later';                        // recording, a dialog open…
    const h = AB.folderSupported() ? await AB.handles.get('backupDir') : null;
    if (h && (await h.queryPermission({ mode: 'readwrite' }).catch(() => 'denied')) === 'granted') return (await this._backupToFolder(h)) ? 'saved' : 'failed';
    this._showDue(true, !!h);
    return 'due';
  }

  async _backupToFolder(h) {
    this._bkRunning = true;
    try {
      await this.flush();
      const blob = await this.vault.exportBackup();
      const chk = await this.vault.verifyBackup(blob);
      if (chk.bad) throw new Error('verify');
      const fh = await h.getFileHandle(AB.autoName(), { create: true });
      const w = await fh.createWritable();
      await w.write(blob); await w.close();
      const names = [];
      for await (const [n, e] of h.entries()) if (e.kind === 'file') names.push(n);
      for (const n of AB.toPrune(names, this.bkSettings().keep)) await h.removeEntry(n).catch(() => {});
      ls.set('lib.backupAt', Date.now()); ls.set('bk.lastAuto', Date.now());
      this.lastBackupCheck = chk;
      this._showDue(false);
      this.c.toast(t('bkAutoSaved', { n: num(chk.docs), size: fmtSize(blob.size) }), 5000);
      this.renderBackupUI();
      return true;
    } catch (_) {
      this._showDue(true, true);
      this.c.toast(t('bkAutoFailed'), 7000);
      return false;
    } finally { this._bkRunning = false; }
  }

  _showDue(on, folder = false) {
    const el = $('bk-due');
    if (!el) return;
    el.hidden = !on;
    if (on) $('bk-due-text').textContent = t(folder ? 'bkDueFolder' : 'bkDue', { when: this.bkSettings().last ? fmtDate(this.bkSettings().last) : t('bkNever') });
  }

  /** The "Back up now" button on the due bar (a tap, so the browser may show its permission or save dialog). */
  async backupNowFromBar() {
    const h = AB.folderSupported() ? await AB.handles.get('backupDir') : null;
    if (h) {
      const p = await h.requestPermission({ mode: 'readwrite' }).catch(() => 'denied');
      if (p === 'granted') { await this._backupToFolder(h); return; }
    }
    if (await this.backup()) this._showDue(false);
  }

  async chooseBackupFolder() {
    if (!AB.folderSupported()) return;
    let h;
    try { h = await window.showDirectoryPicker({ id: 'chandydocument-backups', mode: 'readwrite' }); } catch (_) { return; }   // cancelled
    await AB.handles.set('backupDir', h);
    this.renderBackupUI();
    this.c.toast(t('bkFolderSet', { name: h.name }), 4000);
    if (this.bkSettings().period !== 'off') this.autoCheck();
  }

  async setBackupOption(key, v) {
    if (key === 'binDays' && v > 0) {
      const r = await this.c.dialog({ title: t('binAuto'), html: `<p>${esc(t('binAutoConfirm', { d: num(v) }))}</p>`, ok: t('binAutoOn'), danger: true });
      if (!r.ok) { this.renderBackupUI(); return; }
    }
    ls.set('bk.' + key, v);
    this.renderBackupUI();
    if (this.active) this.autoCheck();
  }

  async renderBackupUI() {
    const s = this.bkSettings();
    const mark = (id, v) => $(id)?.querySelectorAll('button[data-v]').forEach((b) => b.classList.toggle('on', b.dataset.v === String(v)));
    mark('set-bk', s.period); mark('set-bk-keep', s.keep); mark('set-bin', s.binDays);
    const fs = AB.folderSupported();
    const h = fs ? await AB.handles.get('backupDir') : null;
    if ($('bk-folder-row')) $('bk-folder-row').hidden = !fs;
    if ($('bk-keep-row')) $('bk-keep-row').hidden = !fs || !h;
    if ($('bk-folder-name')) $('bk-folder-name').textContent = h ? h.name : t('bkFolderNone');
    if ($('bk-auto-note')) $('bk-auto-note').textContent = (fs ? t(h ? 'bkNoteFolder' : 'bkNoteChoose') : t('bkNoteNoFolder')) + ' ' + t('bkLast', { when: s.last ? fmtDate(s.last) : t('bkNever') });
    if ($('bin-auto-note')) $('bin-auto-note').textContent = t('binAutoHelp') + (this.binWaiting ? ' ' + t('binAutoWaiting', { n: num(this.binWaiting) }) : '');
  }

  async _patch(id, patch) {
    try {
      const d = await this.vault.updateDoc(id, { ...patch, updatedAt: false });
      this._replace(d);
      this.render();
      if (this.c.saved) this.c.saved();
    } catch (e) { this.c.toast(`${t('saveFailed')} — ${this._why(e)}`, 6000); }
  }

  // ------------------------------------------------------------------ v2.2: text, details, suggestions, related, versions
  /** Keep the document's readable text (encrypted, this device only) for suggestions and related documents. */
  /** source: 'pdf' | 'doc' | 'none' (nothing readable: a scan or photo — needs OCR; nothing is guessed). */
  /** 'ocr' when some of the text was read from page images on this device (info: ocrAt, ocrPages, uncertain, ocrConf). */
  async storeText(id, text, source = 'pdf', info = {}) {
    if (!this.active || !id || (!text && source !== 'none')) return;
    const full = String(text || '');
    const v = full.slice(0, TEXT_MAX);
    const rec = { t: v, source, at: Date.now(), ...info };
    if (full.length > TEXT_MAX) rec.cut = true;          // the Knowledge Centre says when a document is only partly searchable
    try {
      await this.vault.kvSet('text:' + id, rec); this._grams.delete(id); this._textHits = null;
      if (this._newIds.delete(id) && v) this.x.suggestFor(id).catch(() => {});   // v3.4.1: on-device folder suggestion
      if (this._ocrNeed) { if (Library.needsOcr(rec)) this._ocrNeed.add(id); else this._ocrNeed.delete(id); }
    } catch (_) { /* not fatal */ }
  }
  /** A text record with pages that have no text, not yet read with on-device OCR. */
  static needsOcr(r) { return !!r && !r.ocrAt && (r.source === 'none' || (Array.isArray(r.empty) && r.empty.length > 0)); }
  /** Documents whose text was read but which have pages needing OCR (scans, photos), oldest first. */
  async ocrPending() {
    if (!this._ocrNeed) {
      const need = new Set();
      for (const k of await this.vault.kvKeys('text:')) { const r = await this.vault.kvGet(k).catch(() => null); if (Library.needsOcr(r)) need.add(k.slice(5)); }
      this._ocrNeed = need;
    }
    return this.all.filter((d) => this._ocrNeed.has(d.id) && !d.remote && !M.inBin(d) && !d.damaged && (d.kind === 'pdf' || d.kind === 'image'))
      .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0)).map((d) => d.id);
  }
  /**
   * v2.2: search inside the documents' text kept on this device (text layer, Word text, or OCR). Khmer is written
   * without spaces between words and OCR may add some, so spaces are ignored on both sides. Runs after typing pauses;
   * a newer query abandons an older one. Nothing leaves the device.
   */
  _searchText(q) {
    clearTimeout(this._searchTimer);
    const seq = this._searchSeq = (this._searchSeq || 0) + 1;
    const norm = (s) => String(s || '').toLowerCase().replace(/[\s\u200b\u200c\u200d]+/g, '');
    const key = norm(q);
    if (key.length < 2) { this._textHits = { q, hits: new Set() }; return; }
    this._searchTimer = setTimeout(async () => {
      const hits = new Set();
      for (const d of this.docs) {
        if (seq !== this._searchSeq) return;
        const tx = await this._text(d.id);
        if (tx && norm(tx).includes(key)) hits.add(d.id);
      }
      if (seq !== this._searchSeq || !this.active) return;
      this._textHits = { q, hits };
      if (hits.size) this.render();
    }, 250);
  }
  /**
   * v2.4 advanced search: several fields combined (all must match). Everything is worked out on this device; fields
   * that look inside the text (institution, person, number, subject, content) read the stored text of each document,
   * «notes» reads the typed notes, answers and conversations saved with it.
   */
  async advSearch() {
    const f0 = (this.adv && this.adv.f) || {};
    const projects = this.c.projects ? this.c.projects() : [];
    const field = (k, type = 'text') => `<label>${esc(t('advF_' + k))}<input type="${type}" id="adv-${k}" value="${esc(f0[k] || '')}" maxlength="120"></label>`;
    const r = await this.c.dialog({ title: t('advOpen'), ok: t('advGo'), html: `<div class="w-form adv-form"><p class="muted">${esc(t('advNote'))}</p>
      ${field('title')}${field('text')}<div class="w-two">${field('institution')}${field('person')}</div><div class="w-two">${field('number')}${field('subject')}</div>
      <div class="w-two">${field('from', 'date')}${field('to', 'date')}</div>
      <div class="w-two"><label>${esc(t('libCategory'))}<select id="adv-category"><option value="">—</option>${DI.CATEGORIES.map((c) => `<option value="${c}"${f0.category === c ? ' selected' : ''}>${esc(t('cat_' + c))}</option>`).join('')}</select></label>
        <label>${esc(t('wStatus'))}<select id="adv-status"><option value="">—</option>${M.STATUSES.map((c) => `<option value="${c}"${f0.status === c ? ' selected' : ''}>${esc(t('st_' + c))}</option>`).join('')}</select></label></div>
      <div class="w-two">${field('tag')}${projects.length ? `<label>${esc(t('wProject'))}<select id="adv-project"><option value="">—</option>${projects.map((p) => `<option value="${esc(p.id)}"${f0.project === p.id ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>` : ''}</div>
      ${field('notes')}</div>` });
    if (!r.ok) return;
    const f = {};
    for (const k of ['title', 'text', 'institution', 'person', 'number', 'subject', 'from', 'to', 'category', 'status', 'tag', 'project', 'notes']) { const el = $('adv-' + k); const v = el ? el.value.trim() : ''; if (v) f[k] = v; }
    if (!Object.keys(f).length) { this.adv = null; this.render(); return; }
    const needs = W.advNeeds(f), hits = new Map();
    const proj = f.project ? projects.find((p) => p.id === f.project) : null;
    const projectDocs = proj ? new Set(proj.docs) : null;
    for (const d of this.docs) {
      const x = { doc: d, text: '', number: '', subject: '', notes: '', projectDocs };
      if (needs.text) { x.text = await this._text(d.id); if (f.number) x.number = DI.documentNumber(x.text) || ''; if (f.subject) x.subject = DI.subjectLine(x.text) || ''; }
      if (needs.state) { try { x.notes = W.stateText(await this.vault.loadState(d.id)); } catch (_) { x.notes = ''; } }
      const why = W.advMatch(f, x);
      if (why) hits.set(d.id, why);
    }
    this.adv = { f, hits };
    this.render();
  }

  /** The stored text record of a document (decrypted), or null. */
  /**
   * v3.0: the text a feature needs (task suggestions, writing checks). Extracted text is not synced — each device
   * reads it from the file — so on a second device a document may still be in the cloud or not read yet: download
   * it (sync) and read its text now instead of answering "no text". Never re-reads a document already found to
   * have none (e.g. a scan with OCR off). Returns the text record, or null.
   */
  async ensureText(id) {
    let rec = await this.textRecord(id);
    if (rec && rec.t && rec.source !== 'none') return rec;
    const d = this.all.find((x) => x.id === id);
    if (!d || !this.c.extractText || (rec && !d.remote)) return rec;
    try {
      if (d.remote) {
        if (!this.c.download) return rec;
        this.c.busy(true, t('libOpening'));
        await this.c.download(id);
        await this.refresh();
        rec = await this.textRecord(id);
        if (rec && rec.t && rec.source !== 'none') return rec;
      }
      this.c.busy(true, t('libReadingText'));
      const { doc, files } = await this.vault.loadFiles(id);
      const file = files.find((f) => f.role === 'file') || files.find((f) => f.role === 'out') || files[0];
      if (!file) return rec;
      const r = await this.c.extractText(doc, file);
      const has = r.text && r.text.replace(/\s/g, '').length >= 20;
      await this.storeText(id, has ? r.text : '', has ? r.source : 'none', { pages: r.pages || 0, empty: (r.empty || []).slice(0, 200), ...(r.ocr || {}) });
      return await this.textRecord(id);
    } catch (e) {
      if (e && e.code === 'offline') this.c.toast(t('syncNeedNet'), 6000);
      return rec;
    } finally { this.c.busy(false); }
  }
  async textRecord(id) { try { return (await this.vault.kvGet('text:' + id)) || null; } catch (_) { return null; } }
  /** Documents on this device whose text has not been read yet (oldest first); removes text of deleted documents. */
  async textPending() {
    const keys = new Set(await this.vault.kvKeys('text:'));
    const ids = new Set(this.all.map((d) => d.id));
    for (const k of keys) if (!ids.has(k.slice(5))) await this.vault.kvDel(k).catch(() => {});
    return this.all.filter((d) => !d.remote && !M.inBin(d) && !d.damaged && !keys.has('text:' + d.id)).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0)).map((d) => d.id);
  }
  async textCounts() {
    let none = 0;
    for (const k of await this.vault.kvKeys('text:')) { const r = await this.vault.kvGet(k).catch(() => null); if (r && r.source === 'none') none++; }
    return { none };
  }
  byHash(sha) { return (sha && this.all.find((x) => x.sha256 === sha && !M.inBin(x))) || null; }
  async _text(id) { try { const r = await this.vault.kvGet('text:' + id); return r && r.t ? r.t : ''; } catch (_) { return ''; } }
  async _gramsOf(id) {
    if (!this._grams.has(id)) this._grams.set(id, DI.grams(await this._text(id)));
    return this._grams.get(id);
  }

  async details(id) {
    const d = this.all.find((x) => x.id === id);
    if (!d) return;
    const opt = (list, cur, pre) => list.map((v) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(t(pre + v))}</option>`).join('');
    // what is known about the document's text (read on this device): source, OCR confidence, uncertain pages
    const tr = await this.textRecord(id);
    const pagesList = (a) => (a || []).slice(0, 30).map((n) => num(n)).join(', ') + ((a || []).length > 30 ? '…' : '');
    let textInfo = '';
    if (tr) {
      if (tr.source === 'ocr') textInfo = t('ocrInfo', { conf: num(tr.ocrConf || 0), pages: pagesList(tr.ocrPages) });
      else if (tr.source === 'none') textInfo = t(tr.ocrAt ? 'ocrInfoNothing' : 'ocrInfoNone');
      else textInfo = t('ocrInfoText');
      if (tr.uncertain && tr.uncertain.length) textInfo += ' ' + t('ocrInfoUncertain', { pages: pagesList(tr.uncertain) });
      if (tr.empty && tr.empty.length && tr.source !== 'none' && !(tr.unreadable && tr.unreadable.length >= tr.empty.length)) textInfo += ' ' + t('ocrInfoEmpty', { pages: pagesList(tr.empty) });
      if (tr.unreadable && tr.unreadable.length) textInfo += ' ' + t('ocrInfoUnreadable', { pages: pagesList(tr.unreadable) });
      if (tr.ocrSkipped) textInfo += ' ' + t('ocrInfoSkipped', { n: num(tr.ocrSkipped) });
    }
    const html = `<div class="dm-form">
      <label>${esc(t('libCategory'))}<select id="dm-cat">${opt(DI.CATEGORIES, d.category || 'other', 'cat_')}</select></label>
      <label>${esc(t('libStatus2'))}<select id="dm-status"><option value="">—</option>${opt(M.STATUSES, d.status || '', 'st_')}</select></label>
      <label>${esc(t('libClass'))}<select id="dm-class">${opt(M.CLASSES, d.classification || 'normal', 'cl_')}</select></label>
      <label>${esc(t('libDocDate'))}<input id="dm-date" type="date" value="${esc(d.docDate || '')}"></label>
      <label>${esc(t('libTags'))}<input id="dm-tags" type="text" value="${esc((d.tags || []).join(', '))}" placeholder="${esc(t('libTagsHelp'))}"></label>
      <p class="muted">${esc(t('libClassNote'))}</p>
      <p class="muted">${esc(t('libOrigName'))}: <span dir="auto">${esc(d.origName || d.name || '')}</span> · ${esc(t('libCreated'))} ${esc(fmtDate(d.createdAt || 0))}</p>
      ${textInfo ? `<p class="muted" id="dm-textinfo">${esc(textInfo)}</p><label class="dm-row"><input type="checkbox" id="dm-reread"> ${esc(t('ocrReread'))}</label>` : ''}</div>`;
    const r = await this.c.dialog({ title: t('libDetails'), html, ok: t('save') });
    if (!r.ok) return;
    const reread = document.getElementById('dm-reread');
    if (reread && reread.checked) {   // forget the stored text: it is read again (with OCR if switched on) on the library screen
      await this.vault.kvDel('text:' + id).catch(() => {});
      this._grams.delete(id); if (this._ocrNeed) this._ocrNeed.delete(id); this._textHits = null;
      if (this.c.readTexts) this.c.readTexts();
    }
    const v = (k) => ($(k) ? $(k).value : '');
    const date = /^\d{4}-\d{2}-\d{2}$/.test(v('dm-date')) ? v('dm-date') : '';
    await this._patch(id, {
      category: v('dm-cat') || 'other', status: v('dm-status'), classification: v('dm-class') || 'normal', docDate: date,
      tags: M.normTags(v('dm-tags').split(/[,،]/)), origName: d.origName || d.name || '',
    });
  }

  /** Suggestions computed on this device from the document's text; each one is applied only if ticked. */
  async suggest(id) {
    const d = this.all.find((x) => x.id === id);
    if (!d) return;
    const text = await this._text(id);
    if (!text) { await this.c.dialog({ title: t('libSuggest'), html: `<p>${esc(t('libNoText'))}</p>`, cancel: null }); return; }
    const cat = DI.categorize(text, d.title || d.name);
    const name = DI.suggestName(text, d.name || '');
    const date = DI.documentDate(text);
    const tags = DI.suggestTags(text, cat.category).map((x) => x.replace(/^#/, ''));
    const rows = [];
    if (name && name !== d.title) rows.push(['name', t('libSugName'), name]);
    if (cat.category !== 'other' && cat.category !== d.category) rows.push(['cat', t('libCategory'), t('cat_' + cat.category) + (cat.why ? ` — “${cat.why}”` : '')]);
    if (date && date !== d.docDate) rows.push(['date', t('libDocDate'), date]);
    const newTags = tags.filter((x) => !(d.tags || []).includes(x));
    if (newTags.length) rows.push(['tags', t('libTags'), newTags.join(', ')]);
    if (!rows.length) { await this.c.dialog({ title: t('libSuggest'), html: `<p>${esc(t('libNoSuggest'))}</p>`, cancel: null }); return; }
    const html = `<p class="muted">${esc(t('libSuggestNote'))}</p>` + rows.map(([k, label, val]) => `<label class="dm-row"><input type="checkbox" data-sug="${k}"${k === 'name' ? '' : ' checked'}> <b>${esc(label)}:</b> <span dir="auto">${esc(val)}</span></label>`).join('');
    const r = await this.c.dialog({ title: t('libSuggest'), html, ok: t('libApply') });
    if (!r.ok) return;
    const on = (k) => !!document.querySelector(`#dialog-body [data-sug="${k}"]:checked`);
    const patch = {};
    if (on('name')) { patch.title = name.slice(0, 120); patch.origName = d.origName || d.name || ''; }
    if (on('cat')) patch.category = cat.category;
    if (on('date')) patch.docDate = date;
    if (on('tags')) patch.tags = M.normTags([...(d.tags || []), ...newTags]);
    if (Object.keys(patch).length) {
      await this._patch(id, patch);
      const cur = this.c.currentDoc(); if (patch.title && cur && cur.libId === id) cur.title = patch.title;
    }
  }

  /** v3.1 folder suggestions: the folders where the most similar documents on this device are filed (worked out here,
   *  nothing sent). Returns [{folder, from, score}] best first, at most 3, never the document's current folder. */
  async suggestFolders(id) {
    const d = this.all.find((x) => x.id === id); if (!d) return [];
    const text = await this._text(id); if (!text) return [];
    const items = [];
    for (const x of this.docs) { if (x.id === id || !x.folder || x.folder === d.folder) continue; items.push({ id: x.id, text: await this._text(x.id), tags: x.tags, folder: x.folder, title: x.title || x.name }); }
    if (!items.length) return [];
    const gm = new Map();
    for (const it of items) gm.set(it.id, await this._gramsOf(it.id));
    const list = DI.related({ id, text, tags: d.tags }, items, { limit: 12, gramsOf: (x) => (x.id === id ? DI.grams(text) : gm.get(x.id) || new Set()) });
    const by = new Map();
    for (const r of list) {
      const it = items.find((x) => x.id === r.id), o = by.get(it.folder);
      if (!o) by.set(it.folder, { folder: it.folder, from: it.title, score: r.score }); else o.score += r.score / 2;
    }
    return [...by.values()].sort((x, y) => y.score - x.score).slice(0, 3);
  }

  /** Related documents (on this device) with the reasons; a likely revision can be linked as a newer version. */
  async showRelated(id) {
    const d = this.all.find((x) => x.id === id);
    if (!d) return;
    const text = await this._text(id);
    const items = [];
    for (const x of this.docs) { if (x.id === id) continue; items.push({ id: x.id, text: await this._text(x.id), tags: x.tags, folder: x.folder }); }
    const gm = new Map();
    for (const it of items) gm.set(it.id, await this._gramsOf(it.id));
    const list = DI.related({ id, text, tags: d.tags, folder: d.folder }, items, { gramsOf: (x) => (x.id === id ? DI.grams(text) : gm.get(x.id) || new Set()) });
    if (!list.length) { await this.c.dialog({ title: t('libRelated'), html: `<p>${esc(t(text ? 'libNoRelated' : 'libNoText'))}</p>`, cancel: null }); return; }
    const why = (w) => w.map((x) => t('rel_' + x.k, { v: x.k === 'similar' ? num(x.v) : x.v })).join(' · ');
    const choices = list.map((r) => { const o = this.all.find((x) => x.id === r.id); return [r.id, `${o ? o.title || o.name : '?'} — ${why(r.why)}`]; });
    const pick = await this.c.actionSheet(t('libRelated'), choices, t('libRelatedNote'));
    if (!pick) return;
    const other = this.all.find((x) => x.id === pick);
    const rev = DI.revisionOf({ text }, { text: await this._text(pick) });
    const acts = [['open', t('libOpen')], ...(rev.likely && M.chainOf(other) !== M.chainOf(d) ? [['link', t('libLinkVersion', { name: d.title || d.name })]] : [])];
    const a = acts.length > 1 ? await this.c.actionSheet(other.title || other.name, acts, rev.likely ? t('libMaybeRevision', { p: num(Math.round(rev.similarity * 100)) }) : '') : 'open';
    if (a === 'open') return this.open(pick);
    if (a === 'link') {
      // the newer of the two (by date added) becomes the current version; nothing is deleted or merged
      const [older, newer] = (d.createdAt || 0) <= (other.createdAt || 0) ? [d, other] : [other, d];
      const chain = this.all.filter((x) => M.chainOf(x) === M.chainOf(older));
      await this._patch(newer.id, M.newVersionFields(chain));
      this.c.toast(t('libLinked'));
    }
  }

  async showVersions(id) {
    const d = this.all.find((x) => x.id === id);
    if (!d) return;
    const list = (M.chains(this.all.filter((x) => !M.inBin(x))).get(M.chainOf(d)) || [d]);
    const cur = M.currentOf(list);
    const pick = await this.c.actionSheet(t('libVersions'), list.map((v) => [v.id, `${t('libVersionN', { n: num(v.version || 1) })} — ${v.title || v.name} · ${fmtDate(v.createdAt || 0)}${v.id === cur.id ? ' ✓' : ''}`]), t('libVersionsNote'));
    if (!pick) return;
    const sorted = list.slice().sort((x, y) => (x.version || 1) - (y.version || 1));
    const at = sorted.findIndex((v) => v.id === pick);
    const other = at > 0 ? sorted[at - 1] : sorted[1];      // the version before it (for the first: the next one)
    const a = await this.c.actionSheet(t('libVersions'), [['open', t('libOpen')], ...(other ? [['cmp', t('libCmpWith', { n: num(other.version || 1) })]] : []), ...(pick !== cur.id ? [['current', t('libMakeCurrent')]] : [])], '');
    if (a === 'open') return this.open(pick);
    if (a === 'cmp') return at > 0 ? this.compareVersions(other.id, pick) : this.compareVersions(pick, other.id);
    if (a === 'current') { await this._patch(pick, { currentAt: Date.now() }); this.c.toast(t('libMadeCurrent')); }
  }

  /**
   * v2.2: what changed between two versions — worked out on this device from the stored text (text layer, Word
   * text or OCR), sentence by sentence. Nothing is sent anywhere, so it works for every classification.
   */
  async compareVersions(oldId, newId) {
    const [o, n] = [oldId, newId].map((id) => this.all.find((x) => x.id === id));
    if (!o || !n) return;
    const [ro, rn] = await Promise.all([this.textRecord(oldId), this.textRecord(newId)]);
    const name = (d) => `${t('libVersionN', { n: num(d.version || 1) })} — ${d.title || d.name}`;
    if (!ro || !rn || !ro.t || !rn.t) {
      return this.c.dialog({ title: t('libCmpTitle'), cancel: null, html: `<p>${esc(t('libCmpNoText'))}</p>` });
    }
    const d = DI.diffTexts(ro.t, rn.t);
    const ocr = ro.source === 'ocr' || rn.source === 'ocr';
    const rows = [];
    let skipped = 0;
    const flush = () => { if (skipped) { rows.push(`<p class="cmp-skip">${esc(t('libCmpSame', { n: num(skipped) }))}</p>`); skipped = 0; } };
    d.ops.forEach((op, i) => {
      // unchanged sentences are shown only next to a change (one before, one after)
      const near = op.op !== 'same' || (d.ops[i - 1] && d.ops[i - 1].op !== 'same') || (d.ops[i + 1] && d.ops[i + 1].op !== 'same');
      if (!near) { skipped++; return; }
      flush();
      rows.push(`<p class="cmp-${op.op}" dir="auto">${op.op === 'del' ? '− ' : op.op === 'add' ? '+ ' : ''}${esc(op.text)}</p>`);
    });
    flush();
    const html = `<p class="muted">${esc(name(o))} → ${esc(name(n))}</p>
      <p><b id="cmp-count">${esc(d.added || d.removed ? t('libCmpCounts', { a: num(d.added), r: num(d.removed) }) : t('libCmpNone'))}</b></p>
      ${ocr ? `<p class="muted">${esc(t('libCmpOcr'))}</p>` : ''}${d.truncated || ro.t.length >= 40000 || rn.t.length >= 40000 ? `<p class="muted">${esc(t('libCmpTrunc'))}</p>` : ''}
      <div class="cmp-diff" id="cmp-diff">${rows.join('')}</div><p class="muted">${esc(t('libCmpNote'))}</p>`;
    return this.c.dialog({ title: t('libCmpTitle'), cancel: null, html });
  }

  /** v2.2 «Keep on this device»: download cloud-only documents now, so they open without a connection. */
  async keepOnDevice(ids) {
    let ok = 0, failed = 0;
    for (const id of ids) {
      const d = this.all.find((x) => x.id === id);
      if (!d || !d.remote) continue;
      try { await this.c.download(id); ok++; }
      catch (e) { failed++; if (e && e.code === 'offline') { this.c.busy(false); this.c.toast(t('syncNeedNet'), 6000); break; } }
    }
    this.c.busy(false);
    await this.refresh();
    if (ok || failed) this.c.toast(failed ? t('libKeepSome', { n: num(ok), f: num(failed) }) : t('libKept', { n: num(ok) }), 5000);
  }
  /** Remove this device's copy of the file; it stays in the encrypted cloud copy (checked first) and on other devices. */
  async freeSpace(id) {
    const d = this.all.find((x) => x.id === id);
    if (!d || d.remote) return;
    const cur = this.c.currentDoc();
    if (cur && cur.libId === id) { this.c.toast(t('libFreeOpen'), 5000); return; }
    const r = await this.c.dialog({ title: t('libFree'), html: `<p>${esc(t('libFreeBody', { name: d.title || d.name || '', size: fmtSize(d.size || 0) }))}</p>`, ok: t('libFreeOk') });
    if (!r.ok) return;
    try { await this.c.release(id); await this.refresh(); this.c.toast(t('libFreed'), 5000); }
    catch (e) { this.c.toast(t(e && e.code === 'offline' ? 'syncNeedNet' : e && e.code === 'not_synced' ? 'libFreeNotSynced' : 'libFreeFailed'), 7000); }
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
      // v3.1: every record of the new file is decrypted and checked before it is offered for saving
      const chk = await this.vault.verifyBackup(blob);
      if (chk.bad) throw new Error('verify');
      this.lastBackupCheck = chk;
      const d = new Date();
      await saveFile(blob, `meeting-assistant-backup-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.masbackup`);
      ls.set('lib.backupAt', Date.now());
      this._showDue(false); this.renderBackupUI();
      this.c.busy(false);
      await this.c.dialog({ title: t('backupMake'), html: `<p>${esc(t('backupDone', { size: fmtSize(blob.size) }))}</p><p class="ok-line">${esc(t('backupVerified', { n: num(chk.docs), m: num(chk.items) }))}</p>`, cancel: null });
      return true;
    } catch (e) {
      this.c.busy(false);
      await this.c.dialog({ title: t('backupMake'), html: `<p>${esc(t('backupFailed'))}</p>`, cancel: null });
      return false;
    }
  }

  /** v3.1: check a backup file (any device's) with the password used when it was made — nothing is written. */
  async checkBackup(file) {
    if (!file) return;
    if (!this.active) { if (!(await this.enable())) return; }
    let info;
    try { info = await Vault.readBackup(file); } catch (_) { await this.c.dialog({ title: t('backupCheck'), html: `<p>${esc(t('backupBad'))}</p>`, cancel: null }); return; }
    const n = info.header.records.filter((r) => r.s === 'docs').length;
    const r = await this.c.dialog({ title: t('backupCheck'), html: `<p>${esc(t('backupCheckBody', { n: num(n), date: fmtDate(info.header.createdAt) }))}</p>`, ok: t('backupCheck'), input: { type: 'password', placeholder: t('password') } });
    if (!r.ok || !r.value) return;
    this.c.busy(true, t('backupChecking'));
    try {
      const res = await this.vault.verifyBackup(file, r.value);
      this.c.busy(false);
      const msg = res.bad ? t('backupCheckBad', { b: num(res.bad), m: num(res.items) }) : t('backupCheckOk', { n: num(res.docs), m: num(res.items), date: fmtDate(res.createdAt) });
      await this.c.dialog({ title: t('backupCheck'), html: `<p class="${res.bad ? 'warn-line' : 'ok-line'}">${esc(msg)}</p><p class="muted">${esc(t('backupCheckNote'))}</p>`, cancel: null });
      return res;
    } catch (e) {
      this.c.busy(false);
      await this.c.dialog({ title: t('backupCheck'), html: `<p>${esc(t(e && e.code === 'bad_password' ? 'backupBadPw' : 'backupBad'))}</p>`, cancel: null });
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
    { const kb = $('btn-keep-all'); if (kb) kb.addEventListener('click', () => this.keepOnDevice(this.docs.filter((d) => d.remote).map((d) => d.id))); }   // v3.5.1: offline copies of everything
    $('lib-enable').addEventListener('click', () => this.enable());
    $('lib-search').addEventListener('input', (e) => { this.filter.q = e.target.value; this.render(); });
    if ($('lib-adv')) $('lib-adv').addEventListener('click', (e) => { if (e.target.id === 'lib-adv-open') this.advSearch(); else if (e.target.id === 'lib-adv-clear') { this.adv = null; this.render(); } });
    $('lib-chips').addEventListener('click', (e) => { const b = e.target.closest('[data-chip]'); if (b) { this.filter.chip = b.dataset.chip; this.render(); } });
    $('lib-list').addEventListener('click', (e) => {
      if (e.target.closest('#lib-show-more')) { this._lim = (this._lim || 200) + 200; this.render(); return; }
      if (e.target.closest('#lib-keep-all')) { this.keepOnDevice(this.docs.filter((d) => d.remote).map((d) => d.id)); return; }
      const b = e.target.closest('button[data-a]'); if (!b) return;
      if (b.dataset.a === 'x') { if (this.c.openExtra) this.c.openExtra(b.closest('.lib-item').dataset.x, this.filter.q.trim()); return; }
      const id = b.closest('.lib-item').dataset.id;
      if (this.filter.chip === 'bin') this._menu(id);          // items in the recycle bin: restore or delete
      else if (b.dataset.a === 'open') this.open(id);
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
    // v3.2 automatic backups and retention
    for (const [id, key, num_] of [['set-bk', 'period', false], ['set-bk-keep', 'keep', true], ['set-bin', 'binDays', true]]) {
      $(id)?.addEventListener('click', (e) => { const b = e.target.closest('button[data-v]'); if (b) this.setBackupOption(key, num_ ? Number(b.dataset.v) : b.dataset.v); });
    }
    $('btn-bk-folder')?.addEventListener('click', () => this.chooseBackupFolder());
    $('bk-due-now')?.addEventListener('click', () => this.backupNowFromBar());
    $('bk-due-later')?.addEventListener('click', () => { $('bk-due').hidden = true; });
    setInterval(() => { if (document.visibilityState === 'visible') this.autoCheck(); }, 30 * 60000);
    this.renderBackupUI();
    $('btn-restore').addEventListener('click', () => $('restore-input').click());
    $('btn-backup-check')?.addEventListener('click', () => $('backup-check-input').click());
    $('backup-check-input')?.addEventListener('change', (e) => { const f = e.target.files[0]; e.target.value = ''; this.checkBackup(f); });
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
