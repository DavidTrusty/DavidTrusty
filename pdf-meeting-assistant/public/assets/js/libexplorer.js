// v3.4.1 — folder explorer for the library (works like a file manager): breadcrumb, folder cards with colour, icon and
// counts, pinned / favourite / recent folders, sorting, grid or list, new / rename / move / delete folders, starter
// folders, multi-select (move, copy, delete), drag-and-drop on computers, long-press menus on touch screens, upload
// and import into the open folder, on-device organisation suggestions, Knowledge Centre questions limited to a folder,
// and folders kept on this device only.
// Folder rules are in foldercore.js (pure); documents keep their folder path in their own details (docmeta.js).
import { t, num } from './i18n.js';
import * as F from './foldercore.js';
import * as M from './docmeta.js';
import * as DI from './docintel.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ls = {
  get(k, d) { try { const v = localStorage.getItem('mas.' + k); return v == null ? d : JSON.parse(v); } catch (_) { return d; } },
  set(k, v) { try { localStorage.setItem('mas.' + k, JSON.stringify(v)); } catch (_) { /* ignore */ } },
};
const ICON_SYM = { folder: 'i-folder', meeting: 'i-calendar', law: 'i-library', letter: 'i-doc', report: 'i-answers', slides: 'i-grid', book: 'i-bookmark', person: 'i-home', news: 'i-news', project: 'i-list', star: 'i-star', lock: 'i-lock' };
const DRAG = 'application/x-chandy-items';
const LONG_MS = 550;

export class Explorer {
  /** lib: the Library; c: {dialog, toast, actionSheet, askFolder(path), uploadTo(path), importTo(path), inCloud(id)} */
  constructor(lib, c) {
    this.lib = lib; this.c = c;
    this.sel = new Set();           // selected document ids (select mode)
    this.selecting = false;
    this.sugs = [];                 // [{id, path, reason, key, name}] organisation suggestions waiting for an answer
    this._long = null; this._swallow = null; this._longFired = false; this._longAt = 0;
    this._bind();
  }

  // ------------------------------------------------------------------ state helpers
  get cwd() { return this.lib.cwd; }
  tree() { return F.buildTree(this.lib.docs, this.lib.fdata, this.lib.flocal); }
  sort() { const s = ls.get('lib.fsort', 'name'); return ['name', 'created', 'modified'].includes(s) ? s : 'name'; }
  lang() { return document.documentElement.lang === 'en' ? 'en' : 'km'; }

  go(path) {
    const tr = this.tree();
    this.lib.cwd = path && tr.has(path) ? path : '';
    if (this.lib.cwd) { const o = ls.get('lib.fopen', {}); o[this.lib.cwd] = Date.now(); const keep = Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, 30); ls.set('lib.fopen', Object.fromEntries(keep)); }
    this.lib.filter.chip = 'all';
    if (this.lib.filter.q) { this.lib.filter.q = ''; const s = $('lib-search'); if (s) s.value = ''; }
    this.lib.render();
    const el = $('lx-crumbs'); if (el && el.getBoundingClientRect().top < 0) el.scrollIntoView({ block: 'start' });
  }

  // ------------------------------------------------------------------ render
  /** Called at the end of Library.render(). */
  render() {
    const root = $('lib-x');
    if (!root) return;
    const lib = this.lib, chip = lib.filter.chip, q = lib.filter.q.trim();
    const browsing = chip === 'all' && !q && !lib.adv;
    const tr = this.tree();
    if (lib.cwd && !tr.has(lib.cwd)) lib.cwd = '';
    root.hidden = !lib.active;
    // breadcrumb (also a drop target for every level)
    const crumbs = [{ name: t('lxRoot'), path: '' }, ...F.breadcrumb(lib.cwd)];
    $('lx-crumbs').innerHTML = browsing ? crumbs.map((c, i) => `${i ? '<span class="lx-sep" aria-hidden="true">›</span>' : ''}<button type="button" class="lx-crumb${i === crumbs.length - 1 ? ' cur' : ''}" data-go="${esc(c.path)}" data-drop="${esc(c.path)}"${i === crumbs.length - 1 ? ' aria-current="location"' : ''}>${i ? '' : '<svg aria-hidden="true"><use href="#i-library"/></svg>'}${esc(c.name)}</button>`).join('') : '';
    $('lx-crumbs').hidden = !browsing;
    const node = lib.cwd ? tr.get(lib.cwd) : null;
    $('lx-bar').hidden = !browsing;
    $('lx-here-menu').hidden = !node;
    $('lx-ask').hidden = !node || !node.total;
    $('lx-sort').value = this.sort();
    const local = node && node.local;
    $('lx-local').hidden = !local;
    // quick access (top level only): pinned, favourites, recent
    let quick = '';
    if (browsing && !lib.cwd) {
      const groups = [['lxPinned', F.pinned(tr)], ['lxFavs', F.favourites(tr)], ['lxRecent', F.recentFolders(tr, ls.get('lib.fopen', {}), 6)]];
      quick = groups.filter(([, l]) => l.length).map(([k, l]) => `<div class="lx-qrow"><span class="lx-qh">${esc(t(k))}</span>${l.map((n) => `<button type="button" class="lx-qchip c-${esc((n.meta && n.meta.color) || 'blue')}" data-go="${esc(n.path)}" data-drop="${esc(n.path)}" title="${esc(n.path)}"><svg aria-hidden="true"><use href="#${ICON_SYM[(n.meta && n.meta.icon) || 'folder']}"/></svg>${esc(n.name)}</button>`).join('')}</div>`).join('');
    }
    $('lx-quick').innerHTML = quick; $('lx-quick').hidden = !quick;
    // folders: the open folder's sub-folders, or folder-name matches while searching
    const view = ls.get('lib.view', 'grid') === 'list' ? 'list' : 'grid';
    const list = q && chip === 'all' ? F.searchFolders(tr, q) : browsing ? F.childrenOf(tr, lib.cwd, this.sort()) : [];
    const fl = $('lx-folders');
    fl.className = 'lx-folders ' + view;
    fl.innerHTML = list.map((n) => this._folderCard(n, !!q)).join('');
    fl.hidden = !list.length;
    // starter folders: offered while the library has no folders at all (never moves anything)
    $('lx-start').hidden = !(browsing && !lib.cwd && tr.size === 0 && lib.docs.length >= 0 && !ls.get('lib.startDismissed', false));
    // selection bar
    const sb = $('lx-selbar');
    for (const id of [...this.sel]) if (!lib.docs.some((d) => d.id === id)) this.sel.delete(id);
    sb.hidden = !this.selecting;
    if (this.selecting) $('lx-selcount').textContent = t('lxSelected', { n: num(this.sel.size) });
    $('lx-select').setAttribute('aria-pressed', String(this.selecting));
    root.classList.toggle('selecting', this.selecting);
    // organisation suggestions
    this.sugs = this.sugs.filter((s) => lib.docs.some((d) => d.id === s.id));
    const sg = $('lx-sugs');
    sg.hidden = !this.sugs.length;
    sg.innerHTML = this.sugs.length ? `<p class="lx-sugh">${esc(t('lxSugHead'))} <small class="muted">${esc(t('lxSugNote'))}</small></p>` + this.sugs.slice(0, 5).map((s) => {
      const d = lib.docs.find((x) => x.id === s.id);
      const target = s.reason === 'new' ? (this.lang() === 'en' ? s.name.en : s.name.km) : s.path;
      return `<div class="lx-sug" data-sid="${esc(s.id)}"><span dir="auto"><b>${esc(d.title || d.name)}</b> → 📁 ${esc(target)}${s.reason === 'new' ? ` <small class="muted">(${esc(t('lxSugNew'))})</small>` : ''}${s.why ? ` <small class="muted">· ${esc(s.why)}</small>` : ''}</span>
        <span class="lx-sugbtns"><button type="button" class="btn-secondary" data-sug="yes">${esc(t('lxMoveHere'))}</button><button type="button" class="link-btn" data-sug="no">${esc(t('lxSugNo'))}</button></span></div>`;
    }).join('') : '';
    // document rows: selection boxes and drag handles
    const fine = matchMedia('(pointer: fine)').matches;
    for (const li of document.querySelectorAll('#lib-list .lib-item[data-id]')) {
      const id = li.dataset.id;
      if (fine && chip !== 'bin') li.draggable = true;
      li.classList.toggle('sel', this.sel.has(id));
      if (this.selecting && chip !== 'bin' && !li.querySelector('.lx-check')) li.insertAdjacentHTML('afterbegin', `<label class="lx-check"><input type="checkbox" data-pick="${esc(id)}"${this.sel.has(id) ? ' checked' : ''} aria-label="${esc(t('lxSelect'))}"></label>`);
    }
    // empty folder message
    const empty = $('lx-empty');
    empty.hidden = !(browsing && node && !node.total && !list.length);
  }

  _folderCard(n, showPath) {
    const m = n.meta || {};
    const color = m.color || 'blue', icon = ICON_SYM[m.icon || 'folder'] || 'i-folder';
    const sub = [t('lxDocs', { n: num(n.total) }), n.children.length ? t('lxSubs', { n: num(n.children.length) }) : ''].filter(Boolean).join(' · ');
    return `<li class="lx-folder c-${esc(color)}" data-path="${esc(n.path)}" data-drop="${esc(n.path)}"${matchMedia('(pointer: fine)').matches ? ' draggable="true"' : ''}>
      <button type="button" class="lx-fopen" data-go="${esc(n.path)}"><span class="lx-ficon" aria-hidden="true"><svg class="lx-fshape" viewBox="0 0 48 40"><path d="M3 9a4 4 0 0 1 4-4h11l5 5h18a4 4 0 0 1 4 4v19a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4z"/></svg><svg class="lx-glyph"><use href="#${icon}"/></svg></span>
        <span class="lx-fmain"><b dir="auto">${esc(n.name)}${m.pin ? ' <span class="lx-pin" title="' + esc(t('lxPinned')) + '">📌</span>' : ''}${m.fav ? ' <span class="lx-fav">★</span>' : ''}${n.local ? ' <span class="lx-lockb" title="' + esc(t('lxLocalShort')) + '">🔒</span>' : ''}</b><small>${esc(sub)}${showPath && n.parent ? ' · ' + esc(n.parent) : ''}</small></span></button>
      <button type="button" class="lx-fmore" data-fmenu="${esc(n.path)}" aria-label="${esc(t('libMore'))}"><svg><use href="#i-more"/></svg></button></li>`;
  }

  // ------------------------------------------------------------------ folder records
  _rec(path) {
    for (const [which, dd] of [['synced', this.lib.fdata], ['local', this.lib.flocal]]) for (const [id, r] of Object.entries(dd.items)) if (r.path === path) return { which, id, rec: r };
    return null;
  }
  /** Change (or create) the record of `path`. */
  async _setRec(path, patch, which) {
    const now = Date.now();
    const found = this._rec(path);
    const w = which || (found ? found.which : (this.tree().get(path) || {}).local ? 'local' : 'synced');
    const dd = w === 'local' ? this.lib.flocal : this.lib.fdata;
    if (found && found.which === w) dd.items[found.id] = { ...found.rec, ...patch, modified: now };
    else dd.items[F.newId()] = { path, color: '', icon: '', fav: false, pin: false, key: '', created: now, ...patch, modified: now };
    await this.lib.saveFolders(w);
  }

  async newFolder(parent = this.cwd) {
    const tr = this.tree();
    const parentLocal = parent && tr.get(parent) && tr.get(parent).local;
    const r = await this.c.dialog({ title: t('lxNew'), ok: t('lxCreate'), input: { type: 'text', value: '', placeholder: t('lxNamePh') },
      html: `${parent ? `<p class="muted">${esc(t('lxInside', { f: parent }))}</p>` : ''}${parentLocal ? '' : `<label class="dm-row"><input type="checkbox" id="lx-new-local"> ${esc(t('lxLocalAsk'))}</label><p class="muted lx-note">${esc(t('lxLocalNote'))}</p>`}` });
    if (!r.ok) return null;
    const name = F.cleanName(r.value);
    if (!name) return null;
    const path = F.join(parent, name);
    if (path.split('/').length > 8 || path !== (parent ? parent + '/' + name : name)) { this.c.toast(t('lxTooDeep'), 5000); return null; }
    if (tr.has(path)) { this.c.toast(t('lxExists', { f: name }), 5000); return null; }
    const local = !!parentLocal || !!document.querySelector('#lx-new-local:checked');
    await this._setRec(path, {}, local ? 'local' : 'synced');
    this.c.toast(t('lxCreated', { f: name }));
    return path;
  }

  async createStarters() {
    const recs = F.starterRecords(this.tree(), this.lib.fdata, this.lang());
    const names = Object.values(recs).map((r) => r.path);
    if (!names.length) { this.c.toast(t('lxStartNone')); return; }
    const r = await this.c.dialog({ title: t('lxStartTitle'), ok: t('lxCreate'),
      html: `<p>${esc(t('lxStartBody'))}</p>${Object.entries(recs).map(([id, x]) => `<label class="dm-row"><input type="checkbox" data-st="${esc(id)}" checked> 📁 ${esc(x.path)}</label>`).join('')}<p class="muted">${esc(t('lxStartNote'))}</p>` });
    if (!r.ok) return;
    let n = 0;
    for (const [id, x] of Object.entries(recs)) if (document.querySelector(`#dialog-body [data-st="${id}"]:checked`)) { this.lib.fdata.items[id] = x; n++; }
    if (!n) return;
    await this.lib.saveFolders('synced');
    this.c.toast(t('lxStartDone', { n: num(n) }));
  }

  // ------------------------------------------------------------------ folder menu
  async folderMenu(path) {
    const tr = this.tree(), n = tr.get(path);
    if (!n) return;
    const m = n.meta || {};
    const a = await this.c.actionSheet(n.name, [
      ['open', t('lxOpen')], ['new', t('lxNewSub')], ['upload', t('lxUploadHere')],
      ...(n.total ? [['ask', t('lxAsk')], ['check', t('lxCheck')]] : []),
      ['rename', t('lxRename')], ['look', t('lxLook')], ['move', t('lxMoveFolder')],
      ['fav', t(m.fav ? 'lxUnfav' : 'lxFavAdd')], ['pin', t(m.pin ? 'lxUnpin' : 'lxPinAdd')],
      ['delete', t('lxDelete'), 'danger'],
    ], `${t('lxDocs', { n: num(n.total) })}${n.local ? ' · ' + t('lxLocalShort') : ''}`);
    if (a === 'open') return this.go(path);
    if (a === 'new') { const p = await this.newFolder(path); if (p) this.go(path); return; }
    if (a === 'upload') return this.c.uploadTo(path);
    if (a === 'ask') return this.c.askFolder(path);
    if (a === 'check') return this.checkFolder(path);
    if (a === 'fav') return this._setRec(path, { fav: !m.fav });
    if (a === 'pin') return this._setRec(path, { pin: !m.pin });
    if (a === 'rename') return this.renameFolder(path);
    if (a === 'look') return this.lookFolder(path);
    if (a === 'move') { const to = await this.pickFolder(t('lxMoveFolderTo', { f: n.name }), { exclude: path, allowRoot: true }); if (to != null) await this.moveFolder(path, F.join(to, n.name)); return; }
    if (a === 'delete') return this.deleteFolder(path);
  }

  async renameFolder(path) {
    const n = this.tree().get(path); if (!n) return;
    const r = await this.c.dialog({ title: t('lxRename'), ok: t('save'), input: { type: 'text', value: n.name } });
    const name = r.ok ? F.cleanName(r.value) : '';
    if (!name || name === n.name) return;
    await this.moveFolder(path, F.join(n.parent, name));
  }

  async moveFolder(from, to) {
    const lib = this.lib;
    const p = F.movePlan(this.tree(), lib.all, lib.fdata, lib.flocal, from, to);
    if (!p.ok) { this.c.toast(t('lxMoveErr_' + p.error, { f: to }), 6000); return false; }
    lib.fdata = p.items.synced; lib.flocal = p.items.local;
    await lib.saveFolders('synced'); await lib.saveFolders('local');
    await lib.patchMany(p.docs.map((x) => [x.id, { folder: x.folder }]));
    if (F.isInside(lib.cwd, from)) lib.cwd = F.join(to, lib.cwd.slice(from.length + 1));
    // the new place may be inside a device-only folder: its documents become confidential like any moved there
    const tr = this.tree();
    if (tr.get(to) && tr.get(to).local) await this._confidentialFor(p.docs.map((x) => x.id));
    lib.render();
    return true;
  }

  async lookFolder(path) {
    const n = this.tree().get(path); if (!n) return;
    const m = n.meta || {};
    const r = await this.c.dialog({ title: t('lxLook'), ok: t('save'),
      html: `<p class="lx-pickh">${esc(t('lxColour'))}</p><div class="lx-swatches">${F.COLORS.map((c) => `<label class="lx-sw c-${c}"><input type="radio" name="lx-col" value="${c}"${(m.color || 'blue') === c ? ' checked' : ''}><span aria-label="${esc(t('lxCol_' + c))}"></span></label>`).join('')}</div>
        <p class="lx-pickh">${esc(t('lxIcon'))}</p><div class="lx-icons">${F.ICONS.map((i) => `<label class="lx-ic"><input type="radio" name="lx-ico" value="${i}"${(m.icon || 'folder') === i ? ' checked' : ''}><span><svg><use href="#${ICON_SYM[i]}"/></svg></span></label>`).join('')}</div>` });
    if (!r.ok) return;
    const col = (document.querySelector('#dialog-body input[name="lx-col"]:checked') || {}).value || '';
    const ico = (document.querySelector('#dialog-body input[name="lx-ico"]:checked') || {}).value || '';
    await this._setRec(path, { color: F.COLORS.includes(col) ? col : '', icon: F.ICONS.includes(ico) ? ico : '' });
  }

  async deleteFolder(path) {
    const lib = this.lib, n = this.tree().get(path); if (!n) return;
    const p = F.deletePlan(lib.docs, lib.fdata, lib.flocal, path);
    const html = p.bin.length
      ? `<p>${esc(t('lxDeleteBodyDocs', { f: n.name, n: num(p.bin.length), s: num(n.children.length) }))}</p><p class="muted">${esc(t('lxDeleteBin'))}</p>`
      : `<p>${esc(t('lxDeleteBody', { f: n.name }))}</p>`;
    const r = await this.c.dialog({ title: t('lxDelete'), html, ok: p.bin.length ? t('lxDeleteOkDocs', { n: num(p.bin.length) }) : t('lxDelete'), danger: true });
    if (!r.ok) return;
    const now = Date.now();
    const cur = lib.c.currentDoc();
    if (cur && cur.libId && p.bin.includes(cur.libId)) { await lib.flush(); cur.libId = null; lib.dirty = false; lib.c.goHome(true); }
    await lib.patchMany(p.bin.map((id) => [id, { binnedAt: now }]));
    lib.fdata = p.items.synced; lib.flocal = p.items.local;
    await lib.saveFolders('synced'); await lib.saveFolders('local');
    if (F.isInside(lib.cwd, path)) lib.cwd = n.parent;
    lib.render();
    this.c.toast(p.bin.length ? t('lxDeletedDocs', { n: num(p.bin.length) }) : t('lxDeleted'), 6000);
  }

  // ------------------------------------------------------------------ choose a folder (move, copy, upload)
  /** Resolves with the chosen folder path ('' = top level when allowRoot), or null. A new folder can be made on the way. */
  async pickFolder(title, opts = {}) {
    let tr = this.tree();
    const rows = () => {
      const out = [];
      const walk = (path, depth) => { for (const n of F.childrenOf(tr, path, 'name')) { if (opts.exclude && F.isInside(n.path, opts.exclude)) continue; out.push({ n, depth }); walk(n.path, depth + 1); } };
      walk('', 0);
      return out;
    };
    const sug = (opts.suggest || []).filter((s) => s.path && tr.has(s.path));
    for (;;) {
      const list = rows();
      const html = `${sug.length ? `<p class="lx-pickh">${esc(t('lxSugFor'))}</p><div class="lx-pick">${sug.map((s) => `<label class="lx-prow sug"><input type="radio" name="lx-to" value="${esc(s.path)}"> 📁 <span dir="auto">${esc(s.path)}</span> <small class="muted">${esc(t('lxWhy_' + s.reason))}</small></label>`).join('')}</div>` : ''}
        <div class="lx-pick" role="radiogroup">${opts.allowRoot ? `<label class="lx-prow"><input type="radio" name="lx-to" value=""${opts.current === '' ? ' checked' : ''}> <b>${esc(t('lxRoot'))}</b></label>` : ''}${list.map(({ n, depth }) => `<label class="lx-prow c-${esc((n.meta && n.meta.color) || 'blue')}" style="padding-inline-start:${12 + depth * 18}px"><input type="radio" name="lx-to" value="${esc(n.path)}"${opts.current === n.path ? ' checked' : ''}> <svg aria-hidden="true"><use href="#${ICON_SYM[(n.meta && n.meta.icon) || 'folder']}"/></svg> <span dir="auto">${esc(n.name)}</span>${n.local ? ' 🔒' : ''} <small class="muted">${esc(num(n.total))}</small></label>`).join('') || `<p class="muted">${esc(t('lxNoFolders'))}</p>`}</div>
        <button type="button" class="link-btn" id="lx-pick-new">＋ ${esc(t('lxNew'))}</button>`;
      const pending = this.c.dialog({ title, html, ok: t('lxMoveHere') });
      const nb = $('lx-pick-new');
      let wantNew = false;
      if (nb) nb.onclick = () => { wantNew = true; $('dialog-cancel').click(); };
      const r = await pending;
      if (wantNew) {
        const sel = '';
        const p = await this.newFolder(sel);
        tr = this.tree();
        if (p) { opts = { ...opts, current: p }; }
        continue;
      }
      if (!r.ok) return null;
      const v = document.querySelector('#dialog-body input[name="lx-to"]:checked');
      if (!v) return null;
      return v.value;
    }
  }

  // ------------------------------------------------------------------ documents
  /** Move documents into `path` (documents moved into a device-only folder become confidential). */
  async moveDocs(ids, path) {
    const lib = this.lib;
    ids = ids.filter((id) => lib.all.some((d) => d.id === id && M.normFolder(d.folder) !== path));
    if (!ids.length) return 0;
    const tr = this.tree();
    if (path && tr.get(path) && tr.get(path).local) { if (!(await this._confidentialFor(ids, true))) return 0; }
    await lib.patchMany(ids.map((id) => [id, { folder: path }]));
    this.c.toast(t('lxMoved', { n: num(ids.length), f: path || t('lxRoot') }), 5000);
    return ids.length;
  }

  /** Documents going into a device-only folder are classified confidential (sync does not upload them). Documents
   *  already in the cloud keep their cloud copy (v3.3 rule) — the owner is told. ask=true: confirm first. */
  async _confidentialFor(ids, ask = false) {
    const lib = this.lib;
    const up = ids.map((id) => lib.all.find((d) => d.id === id)).filter((d) => d && !['confidential', 'restricted'].includes(d.classification || 'normal'));
    if (!up.length) return true;
    const cloud = up.filter((d) => this.c.inCloud && this.c.inCloud(d.id));
    if (ask) {
      const r = await this.c.dialog({ title: t('lxLocalShort'), ok: t('lxMoveHere'),
        html: `<p>${esc(t('lxLocalMoveBody', { n: num(up.length) }))}</p>${cloud.length ? `<p class="lx-warn">${esc(t('lxLocalCloudWarn', { n: num(cloud.length) }))}</p>` : ''}` });
      if (!r.ok) return false;
    }
    await lib.patchMany(up.map((d) => [d.id, { classification: 'confidential' }]));
    return true;
  }

  /** Copy documents (files, details and readable text) into `path`. */
  async copyDocs(ids, path) {
    const lib = this.lib;
    let n = 0;
    const tr = this.tree();
    const local = path && tr.get(path) && tr.get(path).local;
    for (const id of ids) {
      try {
        const { doc, files } = await lib.vault.loadFiles(id);
        const keep = ['title', 'name', 'kind', 'scan', 'pageCount', 'category', 'status', 'classification', 'docDate', 'tags', 'origName', 'number'];
        const meta = {};
        for (const k of keep) if (doc[k] !== undefined) meta[k] = doc[k];
        meta.title = t('lxCopyOf', { name: doc.title || doc.name });
        meta.folder = path;
        if (local && !['confidential', 'restricted'].includes(meta.classification || 'normal')) meta.classification = 'confidential';
        const nid = await lib.addDocument(meta, files.map((f) => ({ name: f.name, type: f.type, role: f.role, info: f.info, data: f.blob })), { quiet: true });
        if (nid) { const tx = await lib.textRecord(id); if (tx) await lib.vault.kvSet('text:' + nid, tx).catch(() => {}); n++; }
      } catch (_) { /* listed below */ }
    }
    lib.render();
    if (lib.c.saved) lib.c.saved();
    this.c.toast(n === ids.length ? t('lxCopied', { n: num(n), f: path || t('lxRoot') }) : t('lxCopyPartial', { n: num(n), m: num(ids.length) }), 5000);
    return n;
  }

  async binDocs(ids) {
    const lib = this.lib;
    const r = await this.c.dialog({ title: t('libDelete'), html: `<p>${esc(t('lxBinMany', { n: num(ids.length) }))}</p>`, ok: t('libBinOk'), danger: true });
    if (!r.ok) return;
    const cur = lib.c.currentDoc();
    if (cur && cur.libId && ids.includes(cur.libId)) { await lib.flush(); cur.libId = null; lib.dirty = false; lib.c.goHome(true); }
    const now = Date.now();
    await lib.patchMany(ids.map((id) => [id, { binnedAt: now }]));
    this.c.toast(t('libBinned'));
  }

  setSelecting(on) { this.selecting = !!on; if (!on) this.sel.clear(); this.lib.render(); }

  async selAction(k) {
    const ids = [...this.sel];
    if (!ids.length) { this.c.toast(t('lxPickFirst')); return; }
    if (k === 'move') { const to = await this.pickFolder(t('lxMoveN', { n: num(ids.length) }), { allowRoot: true, current: this.cwd }); if (to == null) return; await this.moveDocs(ids, to); }
    if (k === 'copy') { const to = await this.pickFolder(t('lxCopyN', { n: num(ids.length) }), { allowRoot: true, current: this.cwd }); if (to == null) return; await this.copyDocs(ids, to); }
    if (k === 'delete') await this.binDocs(ids);
    this.setSelecting(false);
  }

  // ------------------------------------------------------------------ organisation suggestions (on this device)
  /** A document was just added and its text read: suggest a folder if it is not filed yet. Nothing is sent anywhere. */
  async suggestFor(id) {
    const lib = this.lib, d = lib.docs.find((x) => x.id === id);
    if (!d || M.normFolder(d.folder) || this.sugs.some((s) => s.id === id)) return;
    const text = await lib._text(id);
    const cat = DI.categorize(text || '', d.title || d.name);
    const similar = await lib.suggestFolders(id).catch(() => []);
    const s = F.suggest(this.tree(), cat.category, similar, '');
    if (!s.length) return;
    this.sugs.push({ id, ...s[0], why: cat.category !== 'other' ? t('cat_' + cat.category) : '' });
    lib.render();
  }
  async answerSug(id, yes) {
    const s = this.sugs.find((x) => x.id === id);
    this.sugs = this.sugs.filter((x) => x.id !== id);
    if (s && yes) {
      let path = s.path;
      if (s.reason === 'new') {
        const st = F.STARTERS.find((x) => x.key === s.key);
        path = this.lang() === 'en' ? st.en : st.km;
        if (!this.tree().has(path)) await this._setRec(path, { color: st.color, icon: st.icon, key: st.key }, 'synced');
      }
      await this.moveDocs([id], path);
    }
    this.lib.render();
  }

  /** Documents in `path` (and below) that look like they belong to another kind of folder. */
  async checkFolder(path = '') {
    const lib = this.lib, tr = this.tree();
    const docs = lib.docs.filter((d) => !path || F.isInside(M.normFolder(d.folder), path));
    const cats = new Map();
    for (const d of docs) { const tx = await lib._text(d.id); cats.set(d.id, DI.categorize(tx || '', d.title || d.name).category); }
    const found = F.misplaced(tr, docs, (d) => cats.get(d.id));
    if (!found.length) { await this.c.dialog({ title: t('lxCheck'), html: `<p>${esc(t('lxCheckNone'))}</p>`, cancel: null }); return; }
    const target = (key) => { const n = [...tr.values()].find((x) => F.kindOf(x) === key); return n ? n.path : ''; };
    const rows = found.map((f) => ({ ...f, to: target(f.expected) })).filter((f) => f.to);
    if (!rows.length) { await this.c.dialog({ title: t('lxCheck'), html: `<p>${esc(t('lxCheckNone'))}</p>`, cancel: null }); return; }
    const r = await this.c.dialog({ title: t('lxCheck'), ok: t('lxMoveTicked'),
      html: `<p class="muted">${esc(t('lxCheckNote'))}</p>` + rows.map((f) => { const d = lib.docs.find((x) => x.id === f.id); return `<label class="dm-row"><input type="checkbox" data-mv="${esc(f.id)}"> <span dir="auto"><b>${esc(d.title || d.name)}</b> <small class="muted">(${esc(t('cat_' + f.category))})</small><br>📁 ${esc(f.folder)} → 📁 ${esc(f.to)}</span></label>`; }).join('') });
    if (!r.ok) return;
    for (const f of rows) if (document.querySelector(`#dialog-body [data-mv="${f.id}"]:checked`)) await this.moveDocs([f.id], f.to);
  }

  // ------------------------------------------------------------------ events: clicks, drag-and-drop, long press
  /** The one click a browser may send when a long press is released: ignored (on that card, within 400 ms). */
  _swallowClick(e) {
    const w = this._swallow;
    if (!w) return false;
    this._swallow = null;
    if (Date.now() > w.until || !w.el || !w.el.contains(e.target)) return false;
    e.preventDefault(); e.stopPropagation();
    return true;
  }
  _bind() {
    const root = $('lib-x');
    if (!root) return;
    root.addEventListener('click', (e) => {
      if (this._swallowClick(e)) return;
      const g = e.target.closest('[data-go]'); if (g) { this.go(g.dataset.go); return; }
      const fm = e.target.closest('[data-fmenu]'); if (fm) { this.folderMenu(fm.dataset.fmenu); return; }
      const s = e.target.closest('[data-sug]'); if (s) { this.answerSug(s.closest('[data-sid]').dataset.sid, s.dataset.sug === 'yes'); return; }
      const b = e.target.closest('button[id]'); if (!b) return;
      if (b.id === 'lx-newf') this.newFolder();
      else if (b.id === 'lx-upload') this.c.uploadTo(this.cwd);
      else if (b.id === 'lx-import') this.c.importTo(this.cwd);
      else if (b.id === 'lx-select') this.setSelecting(!this.selecting);
      else if (b.id === 'lx-ask') this.c.askFolder(this.cwd);
      else if (b.id === 'lx-here-menu') this.folderMenu(this.cwd);
      else if (b.id === 'lx-start-yes') this.createStarters();
      else if (b.id === 'lx-start-no') { ls.set('lib.startDismissed', true); this.lib.render(); }
      else if (b.id === 'lx-sel-move') this.selAction('move');
      else if (b.id === 'lx-sel-copy') this.selAction('copy');
      else if (b.id === 'lx-sel-delete') this.selAction('delete');
      else if (b.id === 'lx-sel-all') { for (const li of document.querySelectorAll('#lib-list .lib-item[data-id]')) this.sel.add(li.dataset.id); this.lib.render(); }
      else if (b.id === 'lx-sel-done') this.setSelecting(false);
    });
    $('lx-sort').addEventListener('change', (e) => { ls.set('lib.fsort', e.target.value); this.lib.render(); });
    // select mode: tapping a document picks it instead of opening it (capture phase, before the library's handler)
    const list = $('lib-list');
    list.addEventListener('click', (e) => {
      if (this._swallowClick(e)) return;
      if (!this.selecting || this.lib.filter.chip === 'bin') return;
      const li = e.target.closest('.lib-item[data-id]'); if (!li) return;
      e.preventDefault(); e.stopPropagation();
      const id = li.dataset.id;
      if (this.sel.has(id)) this.sel.delete(id); else this.sel.add(id);
      this.lib.render();
    }, true);
    // right-click (computers) and long press (touch) open the menu of a document or folder
    const menuFor = (el) => {
      const li = el.closest('.lib-item[data-id]'); if (li) { this.lib._menu(li.dataset.id); return true; }
      const f = el.closest('.lx-folder[data-path]'); if (f) { this.folderMenu(f.dataset.path); return true; }
      return false;
    };
    for (const host of [root, list]) {
      // (Android also sends its own contextmenu after a long press: the menu is already open, so it is not opened twice)
      host.addEventListener('contextmenu', (e) => { if (e.target.closest('.lib-item[data-id], .lx-folder[data-path]') && this.lib.filter.chip !== 'bin') { e.preventDefault(); if (Date.now() - this._longAt > 1000) menuFor(e.target); } });
      host.addEventListener('pointerdown', (e) => {
        if (e.pointerType === 'mouse' || !e.target.closest('.lib-item[data-id], .lx-folder[data-path]')) return;
        const x = e.clientX, y = e.clientY, target = e.target;
        clearTimeout(this._long);
        this._longFired = false;
        if (this._lpCancel) this._lpCancel({ type: 'reset' });          // a press whose release never arrived
        const card = target.closest('.lib-item[data-id], .lx-folder[data-path]');
        this._long = setTimeout(() => { this._longFired = true; this._longAt = Date.now(); if (navigator.vibrate) try { navigator.vibrate(15); } catch (_) { /* ignore */ } menuFor(target); }, LONG_MS);
        // listened on the document: the card may be re-rendered during the press. Only the click the browser sends
        // right after a long press is released is ignored — never a later tap.
        const cancel = (ev) => {
          if (ev.type === 'pointermove' && Math.hypot(ev.clientX - x, ev.clientY - y) <= 10) return;
          if (ev.type === 'pointerup' && ev.pointerType !== 'mouse' && this._longFired) this._swallow = { until: Date.now() + 400, el: card };
          this._longFired = false;
          clearTimeout(this._long);
          for (const k of ['pointermove', 'pointerup', 'pointercancel']) document.removeEventListener(k, cancel, true);
          this._lpCancel = null;
        };
        this._lpCancel = cancel;
        for (const k of ['pointermove', 'pointerup', 'pointercancel']) document.addEventListener(k, cancel, true);
      });
    }
    // drag-and-drop (computers): documents or folders onto a folder card, a quick-access chip or a breadcrumb level
    const start = (e) => {
      const li = e.target.closest('.lib-item[data-id]'), f = e.target.closest('.lx-folder[data-path]');
      if (!li && !f) return;
      const payload = li ? { docs: this.sel.has(li.dataset.id) ? [...this.sel] : [li.dataset.id] } : { folder: f.dataset.path };
      e.dataTransfer.setData(DRAG, JSON.stringify(payload));
      e.dataTransfer.effectAllowed = 'move';
      root.classList.add('dragging');
    };
    list.addEventListener('dragstart', start); root.addEventListener('dragstart', start);
    const endDrag = () => { root.classList.remove('dragging'); document.querySelectorAll('.drop-over').forEach((x) => x.classList.remove('drop-over')); };
    document.addEventListener('dragend', endDrag);
    root.addEventListener('dragover', (e) => { const z = e.target.closest('[data-drop]'); if (!z || ![...e.dataTransfer.types].includes(DRAG)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'move'; document.querySelectorAll('.drop-over').forEach((x) => x !== z && x.classList.remove('drop-over')); z.classList.add('drop-over'); });
    root.addEventListener('dragleave', (e) => { const z = e.target.closest('[data-drop]'); if (z && !z.contains(e.relatedTarget)) z.classList.remove('drop-over'); });
    root.addEventListener('drop', async (e) => {
      const z = e.target.closest('[data-drop]'); if (!z) return;
      let p = null; try { p = JSON.parse(e.dataTransfer.getData(DRAG) || 'null'); } catch (_) { p = null; }
      endDrag();
      if (!p) return;
      e.preventDefault();
      const to = z.dataset.drop;
      if (p.docs) { await this.moveDocs(p.docs, to); if (this.selecting) this.setSelecting(false); }
      else if (p.folder && p.folder !== to) { const name = p.folder.slice(p.folder.lastIndexOf('/') + 1); await this.moveFolder(p.folder, F.join(to, name)); }
    });
  }
}
