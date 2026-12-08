// v2.1 sync — the screens: turning sync on (with backup prompt, preview, recovery code), connecting another device
// (pairing with a comparison number, or the recovery code), the device list, conflicts, and the status shown in
// Settings and in the header. The work itself is done by sync.js.
import { SyncEngine, fgenOf } from './sync.js';
import * as SC from './synccrypto.js';
import { getCsrf, renewSession, renewable } from './ai.js';
import { t, num, getLang } from './i18n.js';

// v3.4.3 honest sync status and diagnostics (own strings, Khmer and English)
const S3 = {
  km: { local: 'នៅលើឧបករណ៍នេះតែប៉ុណ្ណោះ', notConn: 'មិនទាន់ធ្វើសមកាលកម្ម', up: 'កំពុងផ្ញើទៅពពក…', down: 'កំពុងទាញយកពីពពក…', synced: 'បានធ្វើសមកាលកម្មរួច', pending: 'មានការផ្លាស់ប្តូររង់ចាំ', err: 'បញ្ហាសមកាលកម្ម', offline: 'គ្មានអ៊ីនធឺណិត', envNeeded: 'ឧបករណ៍ផ្សេងមិនទាន់អាចភ្ជាប់បាន',
    connTitle: 'ចូលបណ្ណាល័យរបស់អ្នក', connBody: 'វាយពាក្យសម្ងាត់ ChandyDocument ម្តង ដើម្បីបើកបណ្ណាល័យកណ្តាលរបស់អ្នកនៅលើឧបករណ៍នេះ។ គ្មានអ្វីត្រូវបានលុបទេ — ឯកសារដែលមាននៅលើឧបករណ៍នេះ ត្រូវបានបញ្ចូលទៅក្នុងបណ្ណាល័យ។', connOk: 'ភ្ជាប់',
    envTitle: 'អនុញ្ញាតឱ្យឧបករណ៍ផ្សេងភ្ជាប់', envBody: 'បណ្ណាល័យពពកនេះត្រូវបានបង្កើតដោយកំណែមុន។ វាយពាក្យសម្ងាត់ម្តង ដើម្បីឱ្យទូរស័ព្ទ និងកុំព្យូទ័រផ្សេងទៀតភ្ជាប់ដោយខ្លួនឯង នៅពេលចូល។', done: 'បានភ្ជាប់ — កំពុងធ្វើសមកាលកម្ម', wrong: 'ពាក្យសម្ងាត់មិនត្រឹមត្រូវ ឬបណ្ណាល័យពពកប្រើពាក្យសម្ងាត់ផ្សេង',
    dTitle: 'ព័ត៌មានលម្អិតអំពីសមកាលកម្ម', dLocal: 'ឯកសារនៅលើឧបករណ៍នេះ', dCloud: 'ឯកសារនៅលើពពក (ដែលឧបករណ៍នេះស្គាល់)', dObjects: 'កំណត់ត្រាដែលបានអ៊ិនគ្រីបនៅលើម៉ាស៊ីនមេ', dUp: 'រង់ចាំផ្ញើ', dDown: 'រង់ចាំទាញយក', dNotHere: 'នៅលើពពក ប៉ុន្តែឯកសារមិនទាន់ទាញយកមកឧបករណ៍នេះ (បើកនៅពេលចុច)', dExcl: 'មិនធ្វើសមកាលកម្ម', dLast: 'សមកាលកម្មជោគជ័យចុងក្រោយ', dErr: 'បញ្ហាចុងក្រោយ', dServer: 'សមកាលកម្មនៅលើម៉ាស៊ីនមេ', dConn: 'ឧបករណ៍នេះភ្ជាប់', dDevices: 'ឧបករណ៍ដែលភ្ជាប់', yes: 'បាទ/ចាស', no: 'ទេ', none: 'គ្មាន', damaged: 'ខូច (មិនអាចអាន)', diag: 'ព័ត៌មានលម្អិត',
    dFolders: 'ថតឯកសារ', dOffline: 'ឯកសារដែលអាចបើកបានដោយគ្មានអ៊ីនធឺណិតនៅលើឧបករណ៍នេះ', dMoving: 'កំពុងផ្ទេរឥឡូវនេះ', dHead: 'កំណែបណ្ណាល័យ (ម៉ាស៊ីនមេ / ឧបករណ៍នេះ)',
    mTitle: 'របាយការណ៍ផ្ទេរទៅបណ្ណាល័យកណ្តាល', mFound: 'ឯកសាររកឃើញនៅលើឧបករណ៍នេះ', mUp: 'នៅក្នុងបណ្ណាល័យកណ្តាល', mWait: 'រង់ចាំផ្ញើ', mVer: 'បានពិនិត្យនៅលើម៉ាស៊ីនមេ', mDup: 'ឯកសារដូចគ្នា (មិនបានលុប)', mNone: 'គ្មានឯកសារត្រូវផ្ទេរ',
    s_uploaded: 'នៅក្នុងបណ្ណាល័យ ✓', s_cloud: 'នៅក្នុងបណ្ណាល័យ (មិនទាន់ទាញយកមកទីនេះ)', s_waiting: 'រង់ចាំផ្ញើ', s_damaged: 'មិនផ្ញើ — ឯកសារខូច', mDone: 'ឯកសារទាំង {n} ស្ថិតនៅក្នុងបណ្ណាល័យកណ្តាលហើយ (បានពិនិត្យ)' },
  en: { local: 'Saved on this device only', notConn: 'Not syncing', up: 'Uploading to cloud…', down: 'Downloading from cloud…', synced: 'Fully synced', pending: 'Changes waiting', err: 'Sync problem', offline: 'Offline', envNeeded: 'Other devices cannot join yet',
    connTitle: 'Open your library', connBody: 'Type your ChandyDocument password once to open your central library on this device. Nothing is deleted: documents already on this device are added to the library.', connOk: 'Connect',
    envTitle: 'Let your other devices join', envBody: 'This cloud library was created by an earlier version. Type your password once so your phone and other computers connect by themselves when you sign in.', done: 'Connected — syncing now', wrong: 'Wrong password, or the cloud library uses a different password',
    dTitle: 'Sync details', dLocal: 'Documents on this device', dCloud: 'Documents in the cloud (known to this device)', dObjects: 'Encrypted records on the server', dUp: 'Waiting to upload', dDown: 'Waiting to download', dNotHere: 'In the cloud, file not yet downloaded here (opens on tap)', dExcl: 'Not synced', dLast: 'Last successful sync', dErr: 'Last error', dServer: 'Sync on the server', dConn: 'This device connected', dDevices: 'Connected devices', yes: 'yes', no: 'no', none: 'none', damaged: 'damaged (unreadable)', diag: 'Details',
    dFolders: 'Folders', dOffline: 'Documents that open offline on this device', dMoving: 'Transferring now', dHead: 'Library revision (server / this device)',
    mTitle: 'Migration to the central library', mFound: 'Documents found on this device', mUp: 'In the central library', mWait: 'Waiting to upload', mVer: 'Checked on the server', mDup: 'Identical files (nothing deleted)', mNone: 'nothing to migrate',
    s_uploaded: 'In the library ✓', s_cloud: 'In the library (not downloaded here)', s_waiting: 'Waiting to upload', s_damaged: 'Not sent — damaged file', mDone: 'All {n} documents are in your central library (checked)' },
};
// v3.5.1 (owner request): the chip shows only plain words. The states behind it are unchanged (data-state), so
// "Saved" still appears only after the server acknowledged every change.
S3.km = { ...S3.km, c_saving: 'កំពុងរក្សាទុក…', c_updating: 'កំពុងធ្វើបច្ចុប្បន្នភាព…', c_saved: 'បានរក្សាទុក', c_offline: 'គ្មានអ៊ីនធឺណិត', c_problem: 'បញ្ហាការតភ្ជាប់', mDone: 'ឯកសារទាំង {n} ត្រូវបានរក្សាទុកក្នុងគណនីរបស់អ្នកហើយ' };
S3.en = { ...S3.en, c_saving: 'Saving…', c_updating: 'Updating…', c_saved: 'Saved', c_offline: 'Offline', c_problem: 'Connection problem', mDone: 'All {n} documents are saved in your account' };
const CHIP_WORD = { up: 'c_saving', pending: 'c_saving', down: 'c_updating', synced: 'c_saved', offline: 'c_offline', err: 'c_problem', notConn: 'c_problem', envNeeded: 'c_problem', local: 'c_problem' };
const L3 = (k) => (S3[getLang()] || S3.km)[k] || S3.en[k] || k;

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtSize = (b) => (b >= 1073741824 ? (b / 1073741824).toFixed(1) + ' GB' : b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB');
const ago = (ms) => { if (!ms) return '—'; const d = new Date(ms); return d.toLocaleString(document.documentElement.lang === 'km' ? 'km-KH' : 'en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** POST api/sync.php. Errors carry {code, status, extra} like the rest of the app. */
async function api(a, body, token, retried = false) {
  let res;
  try {
    res = await fetch('api/sync.php', {
      method: 'POST', credentials: 'same-origin', cache: 'no-store',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': getCsrf(), ...(token ? { 'X-Sync-Device': token } : {}) },
      body: JSON.stringify({ a, ...body }),
    });
  } catch (_) { const e = new Error('net'); e.code = 'net'; e.status = 0; throw e; }
  let j = {};
  try { j = await res.json(); } catch (_) { /* ignore */ }
  // v3.4.2: the server session ended → the remembered device starts a new one; send once more
  if (!res.ok && !retried && renewable(res.status, j.error) && (await renewSession())) return api(a, body, token, true);
  // v3.5: the server's per-minute limit was reached (a migration of hundreds of documents): wait as told, then go on —
  // the run pauses instead of failing and starting again later
  if (res.status === 429 && j.error === 'rate_sync' && (retried === false || retried < 3)) { await sleep(Math.min(60, Math.max(1, Number(j.retry_after) || 5)) * 1000); return api(a, body, token, (retried || 0) + 1); }
  if (!res.ok) { const e = new Error(j.error || 'http_' + res.status); e.code = j.error || 'http_' + res.status; e.status = res.status; e.extra = j; throw e; }
  return j;
}

export class SyncUI {
  /**
   * c: library, dialog, toast, actionSheet, busy(on, text), online():bool,
   *    isBusy(key):bool, applied(key, value), docsChanged()
   */
  constructor(c) {
    this.c = c; this.engine = null; this.available = null; this.timer = 0; this.tick = 0;
    this._bind();
  }

  // ------------------------------------------------------------------ lifecycle (called by the app)
  onUnlock() { this.ready = this._onUnlock(); return this.ready; }
  async _onUnlock() {
    const lib = this.c.library;
    if (!lib.active) return;
    this.engine = new SyncEngine({
      vault: lib.vault, api,
      hooks: {
        busy: (k) => this.c.isBusy(k),
        applied: (k, v) => this.c.applied(k, v),
        docsChanged: () => { clearTimeout(this._rt); this._rt = setTimeout(() => lib.refresh(), 300); },
        status: (s, d) => { if ((s === 'error' || s === 'signin') && d && d.code) { this._lastErr = d.code; this._lastErrAt = Date.now(); } this.render(); },
        progress: (p) => { this.progress = p; if (this._onProgress) this._onProgress(p); this.render(); },
        beforeSync: () => lib.flush(),
        confirmMass: (m) => this._confirmMass(m),
      },
    });
    await this.engine.load().catch(() => {});
    this.checkServer();
    this.soon(300);
    this._schedulePoll(1500);
    this.render();
    // v3.5 central library: a device that is signed in but not connected yet (remembered session) asks for the
    // account password once, straight away — the library is the server's, a device never stays local-only
    clearTimeout(this._askT);
    this._askT = setTimeout(() => this._offerConnect(), 1200);
  }

  // ------------------------------------------------------------------ v3.5 revision checks (adaptive, never overlapping)
  // GoDaddy shared hosting: no WebSockets, and Server-Sent Events / long polling would hold one PHP worker per open
  // device out of the pool the account's other sites share. A tiny "head" request (one indexed read, no database
  // write) every 2 s while the app is in use, slower when idle, none while hidden, is the reliable choice.
  _pollDelay() {
    const idle = Date.now() - (this._lastAct || 0);
    return idle < 60000 ? 2000 : idle < 5 * 60000 ? 5000 : idle < 30 * 60000 ? 15000 : 60000;
  }
  _schedulePoll(ms) {
    clearTimeout(this.tick);
    const d = ms == null ? this._pollDelay() : ms;
    this._nextPoll = Date.now() + d;
    this.tick = setTimeout(() => this._poll(), d);
  }
  async _poll() {
    const e = this.engine;
    if (!e) return;
    if (document.hidden) return;                 // resumes on visibilitychange / focus / pageshow
    if (e.enabled && !e.running && !this._polling && this.c.online()) {
      this._polling = true;
      try {
        const r = await api('head', {}, e.conf.token);
        this.serverHead = r.head || 0;
        this.polls = (this.polls || 0) + 1;
        const last = e.conf.lastSync || 0;
        const retry = (e.state === 'error' || e.state === 'offline' || e.state === 'waiting' || e.state === 'signin') && Date.now() - (this._lastRun || 0) > 15000;
        if (this.serverHead > (e.conf.cursor || 0) || this.dirtyAt > last || retry) this.soon(0);
        else if (e.state === 'offline') { e._set('synced'); }
      } catch (x) {
        if (x.code === 'device_revoked' || x.code === 'unknown_action') this.soon(0);   // the full run handles it (or an older server)
        else if (x.code === 'net') { if (e.state !== 'offline') e._set('offline'); }
      } finally { this._polling = false; }
    }
    this._schedulePoll();
  }
  /** The person is using the app: check soon if the next check is far away. */
  _active() {
    this._lastAct = Date.now();
    if (this.engine && this._nextPoll - Date.now() > 2500) this._schedulePoll(300);
  }
  /** Back in the foreground, focus, or online again: check and send at once. */
  _wake() { this._lastAct = Date.now(); if (!this.engine) return; this.soon(200); this._schedulePoll(400); }
  async _offerConnect() {
    const e = this.engine, lib = this.c.library;
    if (!e || e.enabled || this.connecting || this._offered || !lib.active || !this.c.online()) return;
    // v3.5.1: the password was typed at sign-in moments ago — the sign-in connects with it (autoConnect). Never ask
    // again here, even if that connection failed: the chip then shows "Connection problem", and a tap fixes it.
    if (this.pwSignIn) return;
    // test builds keep the older manual flow unless a test opts in (same rule as the sign-in auto-connect)
    try { if (localStorage.getItem('mas.debug') === 'true' && localStorage.getItem('mas.autoSync') !== 'true') return; } catch (_) { /* private mode */ }
    if (await lib.vault.kvGet('syncOptOut').catch(() => null)) return;
    if (!(await this.serverOn())) return;
    if (!document.getElementById('dialog').hidden) { this._askT = setTimeout(() => this._offerConnect(), 5000); return; }
    this._offered = true;
    this.render();
    await this.connectHere();
  }
  onLock() { this.pwSignIn = 0; clearTimeout(this.tick); clearTimeout(this.timer); this.engine = null; this.ready = null; this.render(); }

  // ------------------------------------------------------------------ v3.3: sign in → sync (no codes, no pairing)
  /**
   * Called right after a successful sign-in, with the password the user just typed (kept only for this call).
   * • this device already syncs → make sure the server holds the key wrapped by the CURRENT password
   * • no library on the server yet → create it (this device becomes the first)
   * • a library exists → open its key with the password and connect; the first sync only adds and merges
   * Never asks anything during normal use. Returns a short outcome word (also used by the tests).
   */
  async autoConnect(password) {
    this.connecting = true;
    try { return await this._autoConnect(password); } finally { this.connecting = false; }
  }
  async _autoConnect(password) {
    try {
      if (this.ready) await this.ready;
      const e = this.engine;
      if (!e || !password || !this.c.online()) return 'skipped';
      if (await this.c.library.vault.kvGet('syncOptOut').catch(() => null)) return 'opted-out';
      const info = await api('info', {}, e.conf ? e.conf.token : '');
      this.available = true; this.serverInfo = info;
      const env = (await api('envelopes', {}, e.conf ? e.conf.token : '')).envelopes || {};
      if (e.enabled) {
        let current = false;
        if (env.account) { try { const k = await SC.unwrapWithPassword(env.account.data, password); current = SC.b64u(k) === e.conf.lk; k.fill(0); } catch (_) { /* old password or another key */ } }
        if (!current) await api('envelope-put', { kind: 'account', data: await SC.wrapWithPassword(SC.unb64u(e.conf.lk), password) }, e.conf.token);
        this.accountNote = '';
        this.render();
        return current ? 'connected' : 'envelope-updated';
      }
      let lk = null, how = '';
      if (!info.library) {
        lk = SC.LibraryKeys.generate();
        try { await e.create(lk, { account: await SC.wrapWithPassword(lk, password) }, this._label()); how = 'created'; }
        catch (err) { if (err.code !== 'exists') throw err; lk.fill(0); lk = null; return this._autoConnect(password); }   // another device was quicker
      } else if (env.account) {
        try { lk = await SC.unwrapWithPassword(env.account.data, password); }
        catch (_) { this.accountNote = t('syncAccountOld'); this.render(); return 'password-mismatch'; }
        await e.join(lk, this._label()); how = 'joined';
      } else {
        // a library made by v3.2 (recovery code / pairing only): the first device that already syncs adds the
        // password envelope the next time it is signed in; until then the advanced options still work
        this.accountNote = t('syncAccountPending'); this.render();
        return 'pending';
      }
      lk.fill(0);
      // v3.5: what this device held when it joined the central library (the migration report counts against it)
      try {
        const v = this.c.library.vault;
        if (!(await v.kvGet('sync:migration'))) await v.kvSet('sync:migration', { startedAt: Date.now(), initial: (await v.listDocs()).filter((d) => !d.remote && !d.damaged).length });
      } catch (_) { /* the report is made after the first run instead */ }
      this.accountNote = '';
      this.soon(0);
      this.render();
      return how;
    } catch (err) {
      this._lastErr = err.code || 'error';
      this.render();
      return 'error:' + (err.code || 'error');
    }
  }

  /** v3.3: after a password change on this device, re-wrap the key so other devices sign in with the new one. */
  async passwordChanged(newPassword) {
    const e = this.engine;
    if (!e || !e.enabled || !newPassword) return;
    try { await api('envelope-put', { kind: 'account', data: await SC.wrapWithPassword(SC.unb64u(e.conf.lk), newPassword) }, e.conf.token); }
    catch (_) { /* done again at the next sign-in */ }
  }

  /** v3.3: many documents removed at once — the one question sync may ask. */
  async _confirmMass(m) {
    const r = await this.c.dialog({
      title: t('syncMassTitle'),
      html: `<p>${esc(t(m.where === 'here' ? 'syncMassHere' : 'syncMassThere', { n: num(m.n), total: num(m.total) }))}</p>`,
      ok: t('syncMassDelete'), cancel: t('syncMassKeep'), danger: true,
    });
    return !!r.ok;
  }

  /** v3.3: is sync switched on for this server? (no device needed) */
  async serverOn() {
    try { const i = await api('info', {}, ''); this.available = true; this.serverInfo = i; return true; }
    catch (_) { return false; }
  }

  async checkServer() {
    try { const i = await api('info', {}, this.engine && this.engine.conf ? this.engine.conf.token : ''); this.available = true; this.serverInfo = i; }
    catch (e) { if (e.code === 'sync_off' || e.code === 'sync_unavailable') this.available = false; }
    this.render();
  }

  /** Something was saved: sync a little later (changes are grouped). */
  // v3.5: a change is sent within about half a second (was 4 s); quick successive saves still go in one run
  soon(ms = 500) {
    if (!(this.engine && this.engine.running)) this.dirtyAt = Date.now();
    if (!this.engine || !this.engine.enabled) { this.render(); return; }
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      if (!this.c.online()) { this.engine._set('offline'); return; }
      this._lastRun = Date.now();
      this.engine.sync().then(() => this._afterRun(), () => { /* status shows it */ });
    }, ms);
  }

  // ------------------------------------------------------------------ status
  render() {
    const g = $('set-sync');
    const e = this.engine;
    const on = !!(e && e.enabled);
    const st = e ? e.state : 'off';
    const chip = $('sync-chip');
    if (chip) {
      // v3.4.3: the chip never says "synced" unless the server acknowledged the last sync and nothing changed since.
      const k = this.chipState();
      chip.hidden = !k;
      chip.dataset.state = k || '';
      if (k) $('sync-chip-text').textContent = L3(CHIP_WORD[k] || k);
    }
    if (!g) return;
    g.hidden = !(this.c.library.active && (on || this.available || st === 'revoked'));
    const text = {
      off: t('syncOffText'), idle: t('syncStIdle'), syncing: t('syncStSyncing'), synced: t('syncStSynced', { t: ago(e && e.conf && e.conf.lastSync) }),
      waiting: t('syncStWaiting'), offline: t('syncStOffline'), signin: t('syncStSignin'), revoked: t('syncStRevoked'),
      error: t('syncStError', { c: (this._lastErr || 'error') }),
    }[st] || '';
    $('sync-status').textContent = text;
    $('sync-status').dataset.state = st;
    const show = (id, v) => { const b = $(id); if (b) b.hidden = !v; };
    const libExists = !!(this.serverInfo && this.serverInfo.library);
    // v3.3: sync starts by itself after sign-in. Manual set-up stays only in "Advanced" for emergencies.
    show('btn-sync-on', !on && this.available && !libExists);
    show('btn-sync-join', !on && this.available && libExists);
    for (const id of ['btn-sync-now', 'btn-sync-devices', 'btn-sync-add', 'btn-sync-code', 'btn-sync-check', 'btn-sync-family', 'btn-sync-rotate', 'btn-sync-off']) show(id, on);
    if (this.accountNote && !on) $('sync-status').textContent = this.accountNote;
    if (on) this.engine.conflicts().then((list) => { const b = $('btn-sync-conflicts'); if (b) { b.hidden = !list.length; b.textContent = t('syncConflicts', { n: num(list.length) }); } }).catch(() => {});
    else show('btn-sync-conflicts', false);
  }

  // ------------------------------------------------------------------ turning sync on (first device)
  async enable() {
    const lib = this.c.library;
    await lib.vault.kvDel('syncOptOut').catch(() => {});
    if (!this.c.online()) return this.c.toast(t('syncStOffline'));
    const docs = lib.docs.filter((d) => !d.damaged);
    const size = docs.reduce((a, d) => a + (d.size || 0), 0);
    const cal = await lib.vault.kvGet('calendar').catch(() => null);
    const note = [t('syncOffText'), t('syncPreview', { d: num(docs.length), size: fmtSize(size), e: num(cal && cal.events ? cal.events.length : 0) }), t('syncServerNote'), t('syncBackupFirst')].join('\n\n');
    const a = await this.c.actionSheet(t('syncOn'), [['backup', t('syncBackupNow')], ['go', t('syncHaveBackup')]], note);
    if (!a) return;
    if (a === 'backup' && !(await lib.backup())) return;     // backup failed or was cancelled: stop here
    const lk = SC.LibraryKeys.generate();
    const code = SC.newRecoveryCode();
    if (!(await this._showCode(code))) return;
    try {
      this.c.busy(true, t('syncUploading', { d: 0, n: '…' }));
      await this.engine.create(lk, { recovery: await SC.wrapWithCode(lk, code, 'recovery') }, this._label());
      await this._firstSync();
    } catch (e) {
      this.c.busy(false);
      this._lastErr = e.code || 'error';
      // the library may exist on the server now; this device keeps its key and retries with "Sync now"
      await this.c.dialog({ title: t('syncTitle'), html: `<p>${esc(t('syncStError', { c: e.code || 'error' }))}</p>`, cancel: null });
    }
    this.render();
  }

  async _firstSync() {
    this._onProgress = (p) => this.c.busy(true, p.phase === 'push' ? t('syncUploading', { d: num(p.done), n: num(p.total) }) : t('syncStSyncing'));
    try {
      await this.engine.sync();
      this.c.busy(true, t('syncVerifying'));
      const v = await this.engine.verify();
      this.c.busy(false);
      if (v.allGood) await this.c.dialog({ title: t('syncDoneTitle'), html: `<p>${esc(t('syncDoneBody', { n: num(v.records) }))}</p>`, cancel: null });
      else await this.c.dialog({ title: t('syncTitle'), html: `<p>${esc(t('syncVerifyFail', { n: num(v.mismatched.length + v.missingPieces) }))}</p>`, cancel: null });
    } finally { this._onProgress = null; this.c.busy(false); }
  }

  /** Show a recovery code; resolves true once the user typed its last 4 characters. */
  async _showCode(code, title = t('syncCodeTitle'), body = t('syncCodeBody')) {
    for (;;) {
      const p = this.c.dialog({
        title,
        html: `<p>${esc(body)}</p><p class="sync-code" dir="ltr">${esc(code)}</p><p><button type="button" class="btn-secondary" id="sync-print">${esc(t('syncPrint'))}</button></p><p>${esc(t('syncCodeConfirm'))}</p>`,
        input: { type: 'text', placeholder: '····' },
        ok: t('ok'),
      });
      const pb = $('sync-print');
      if (pb) pb.onclick = () => this._print(title, code, body);
      const r = await p;
      if (!r.ok) return false;
      if (r.value.trim().toUpperCase() === code.replace(/-/g, '').slice(-4)) return true;
      this.c.toast(t('syncCodeWrong'));
    }
  }

  _print(title, code, body) {
    const sheet = $('print-sheet');
    sheet.innerHTML = `<h1>ChandyDocument — ${esc(title)}</h1><p class="sync-code" dir="ltr">${esc(code)}</p><p>${esc(body)}</p><p>${esc(new Date().toLocaleDateString())}</p>`;
    document.body.classList.add('printing-code');
    const done = () => { document.body.classList.remove('printing-code'); sheet.innerHTML = ''; window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    setTimeout(() => { try { window.print(); } catch (_) { /* ignore */ } setTimeout(done, 60000); }, 50);
  }

  _label() {
    const ua = navigator.userAgent;
    const kind = /iPad|Macintosh.*Mobile|Macintosh.*Safari.*Version\/.*(?!Chrome)/.test(ua) && navigator.maxTouchPoints > 1 ? 'iPad' : /iPhone/.test(ua) ? 'iPhone' : /Android/.test(ua) ? (/Mobile/.test(ua) ? 'Android phone' : 'Android tablet') : /Windows/.test(ua) ? 'Windows' : /Mac/.test(ua) ? 'Mac' : 'Browser';
    return `${kind} · ${new Date().toLocaleDateString('en-GB')}`;
  }

  // ------------------------------------------------------------------ connecting another device
  async join() {
    if (!this.c.online()) return this.c.toast(t('syncStOffline'));
    await this.c.library.vault.kvDel('syncOptOut').catch(() => {});
    const a = await this.c.actionSheet(t('syncJoinHow'), [['pair', t('syncJoinPair')], ['code', t('syncJoinCode')]]);
    if (a === 'code') return this._joinWithCode();
    if (a === 'pair') return this._joinByPairing();
  }

  async _joinWithCode() {
    const r = await this.c.dialog({ title: t('syncJoinCode'), html: `<p>${esc(t('syncEnterCode'))}</p>`, input: { type: 'text', placeholder: 'XXXX-XXXX-…' } });
    if (!r.ok) return;
    if (!SC.parseRecoveryCode(r.value)) { this.c.toast(t('syncBadCode'), 5000); return this._joinWithCode(); }
    try {
      this.c.busy(true, t('syncPairWait'));
      const env = (await api('envelopes', {}, '')).envelopes;
      let lk = null;
      for (const kind of ['recovery', 'family']) {
        if (!env[kind]) continue;
        try { lk = await SC.unwrapWithCode(env[kind].data, r.value, kind); break; } catch (_) { /* try the other */ }
      }
      if (!lk) { this.c.busy(false); this.c.toast(t('syncBadCode'), 5000); return; }
      await this.engine.join(lk, this._label());
      lk.fill(0);
      await this._afterJoin();
    } catch (e) { this.c.busy(false); this.c.toast(t('syncStError', { c: e.code || 'error' }), 6000); }
    this.render();
  }

  /**
   * v3.1: test a recovery (or family) code without changing anything — the code must open the envelope the server
   * holds AND give the key this device uses now (an old code from before a key change says so).
   */
  async checkCode() {
    if (!this.engine || !this.engine.enabled || !this.engine.conf) return;
    if (!this.c.online()) return this.c.toast(t('syncStOffline'));
    const r = await this.c.dialog({ title: t('syncCheckCode'), html: `<p>${esc(t('syncCheckCodeBody'))}</p>`, input: { type: 'text', placeholder: 'XXXX-XXXX-…' } });
    if (!r.ok) return;
    if (!SC.parseRecoveryCode(r.value)) { this.c.toast(t('syncBadCode'), 5000); return null; }
    let res = 'nomatch';
    try {
      const env = (await api('envelopes', {}, '')).envelopes;
      const mine = SC.unb64u(this.engine.conf.lk);
      for (const kind of ['recovery', 'family']) {
        if (!env[kind]) continue;
        let lk = null;
        try { lk = await SC.unwrapWithCode(env[kind].data, r.value, kind); } catch (_) { continue; }
        const same = lk.length === mine.length && lk.every((b, i) => b === mine[i]);
        lk.fill(0);
        res = same ? kind : 'stale';
        break;
      }
      mine.fill(0);
    } catch (e) { this.c.toast(t('syncStError', { c: e.code || 'error' }), 6000); return null; }
    const text = res === 'recovery' ? t('syncCheckOk') : res === 'family' ? t('syncCheckOkFamily') : res === 'stale' ? t('syncCheckStale') : t('syncCheckNo');
    await this.c.dialog({ title: t('syncCheckCode'), html: `<p class="${res === 'recovery' || res === 'family' ? 'ok-line' : 'warn-line'}">${esc(text)}</p>`, cancel: null });
    return res;
  }

  async _joinByPairing() {
    const kp = await SC.pairKeys();
    let start;
    try { start = await api('pair-start', { pub: kp.pub }, ''); } catch (e) { return this.c.toast(t('syncStError', { c: e.code || 'error' }), 6000); }
    let cancelled = false, cmp = '';
    const p = this.c.dialog({ title: t('syncJoinPair'), html: `<p>${esc(t('syncPairShow'))}</p><p class="sync-code" dir="ltr">${esc(start.code.replace(/(\d{4})/, '$1 '))}</p><p id="sync-pair-msg" class="muted">${esc(t('syncPairWait'))}</p>`, ok: t('cancel'), cancel: null });
    p.then(() => { cancelled = true; });
    const until = Date.now() + start.ttl * 1000;
    let lk = null;
    while (!cancelled && Date.now() < until) {
      await sleep(2000);
      let r;
      try { r = await api('pair-poll', { code: start.code, pub: kp.pub }, ''); } catch (e) { if (e.code === 'no_code') break; continue; }
      if (r.pubOld && !cmp) {
        cmp = await SC.pairCompare(kp.pub, r.pubOld);
        const m = $('sync-pair-msg');
        if (m) m.innerHTML = `${esc(t('syncPairCompare'))}<br><b class="sync-code" dir="ltr">${esc(cmp.replace(/(\d{3})/, '$1 '))}</b>`;
      }
      if (r.box) { try { lk = await SC.pairOpen(kp.kp, kp.pub, r.pubOld, r.box); } catch (_) { lk = null; } break; }
    }
    if (!cancelled) $('dialog-ok').click();
    if (!lk) { api('pair-cancel', { code: start.code }, '').catch(() => {}); if (!cancelled) this.c.toast(t('syncPairExpired'), 6000); return; }
    try {
      this.c.busy(true, t('syncPairWait'));
      await this.engine.join(lk, this._label());
      lk.fill(0);
      await this._afterJoin();
    } catch (e) { this.c.busy(false); this.c.toast(t('syncStError', { c: e.code || 'error' }), 6000); }
    this.render();
  }

  async _afterJoin() {
    this._onProgress = (p) => this.c.busy(true, t('syncStSyncing') + (p.total ? ` ${num(p.done)}/${num(p.total)}` : ''));
    try { await this.engine.sync(); } finally { this._onProgress = null; this.c.busy(false); }
    await this.c.library.refresh();
    await this.c.dialog({ title: t('syncDoneTitle'), html: `<p>${esc(t('syncJoined'))}</p>`, cancel: null });
  }

  /** Existing device: hand the library key to a new device after both screens show the same number. */
  async addDevice() {
    const r = await this.c.dialog({ title: t('syncAddDevice'), html: `<p>${esc(t('syncPairEnter'))}</p>`, input: { type: 'text', inputMode: 'numeric', placeholder: '0000 0000' } });
    if (!r.ok) return;
    const code = r.value.replace(/\D/g, '');
    const tok = this.engine.conf.token;
    try {
      const look = await api('pair-lookup', { code }, tok);
      const kp = await SC.pairKeys();
      await api('pair-answer', { code, pub: kp.pub }, tok);
      const cmp = await SC.pairCompare(look.pub, kp.pub);
      const ok = await this.c.dialog({ title: t('syncAddDevice'), html: `<p>${esc(t('syncPairCompare'))}</p><p class="sync-code" dir="ltr">${esc(cmp.replace(/(\d{3})/, '$1 '))}</p>`, ok: t('syncPairSame'), cancel: t('syncPairDiff') });
      if (!ok.ok) { await api('pair-cancel', { code }, tok).catch(() => {}); await this.c.dialog({ title: t('syncAddDevice'), html: `<p>${esc(t('syncPairStopped'))}</p>`, cancel: null }); return; }
      await api('pair-send', { code, box: await SC.pairSeal(kp.kp, look.pub, kp.pub, SC.unb64u(this.engine.conf.lk)) }, tok);
      this.c.toast(t('syncPairSent'), 5000);
    } catch (e) {
      this.c.toast(e.code === 'no_code' || e.code === 'bad_code' ? t('syncPairExpired') : t('syncStError', { c: e.code || 'error' }), 6000);
    }
  }

  // ------------------------------------------------------------------ devices, codes, conflicts, off
  async devices() {
    let list;
    try { list = await api('devices', {}, this.engine.conf.token); } catch (e) { return this.c.toast(t('syncStError', { c: e.code || 'error' }), 6000); }
    const items = list.devices.map((d) => [d.id, `${d.label}${d.id === list.me ? ' — ' + t('syncThisDevice') : ''} · ${+d.revoked ? t('syncRemoved') : t('syncLastSeen', { t: ago(d.lastSeen * 1000) })}`, +d.revoked ? 'muted' : '']);
    const pick = await this.c.actionSheet(t('syncDevices'), items.filter(([id]) => id !== list.me).length ? items : items, '');
    const dev = list.devices.find((d) => d.id === pick);
    if (!dev || dev.id === list.me || +dev.revoked) return;
    const r = await this.c.dialog({ title: t('syncRemove'), html: `<p>${esc(t('syncRemoveAsk', { name: dev.label }))}</p>`, ok: t('syncRemove'), danger: true });
    if (!r.ok) return;
    try { await api('revoke', { id: dev.id }, this.engine.conf.token); this.c.toast(t('syncRemoved')); } catch (e) { return this.c.toast(t('syncStError', { c: e.code || 'error' }), 6000); }
    // the removed device may still hold the key (lost or stolen): offer to change it
    const k = await this.c.dialog({ title: t('syncRotate'), html: `<p>${esc(t('syncRotateAfterRemove'))}</p>`, ok: t('syncRotate'), cancel: t('later') });
    if (k.ok) await this.rotateKey(true);
  }

  // ------------------------------------------------------------------ changing the key (v2.1)
  async rotateKey(asked = false) {
    if (!this.c.online()) return this.c.toast(t('syncStOffline'));
    if (!asked) { const r = await this.c.dialog({ title: t('syncRotate'), html: `<p>${esc(t('syncRotateAsk'))}</p>`, ok: t('syncRotate'), danger: true }); if (!r.ok) return; }
    const lk = SC.LibraryKeys.generate();
    const code = SC.newRecoveryCode();
    if (!(await this._showCode(code, t('syncCodeTitle'), t('syncCodeBody')))) { lk.fill(0); return; }
    const label = { sync: t('syncStSyncing'), download: t('syncRotDownload'), begin: t('syncRotBegin'), upload: t('syncRotUpload'), verify: t('syncVerifying'), commit: t('syncRotCommit'), done: '' };
    let step = 'sync';
    this._onProgress = (p) => this.c.busy(true, label[step] + (p && p.total ? ` (${num(p.done)}/${num(p.total)})` : ''));
    try {
      this.c.busy(true, label.sync);
      const r = await this.engine.rotate(lk, { recovery: await SC.wrapWithCode(lk, code, 'recovery') }, (s) => { step = s; this.c.busy(true, label[s] || ''); });
      this.c.busy(false);
      await this.c.dialog({ title: t('syncRotate'), html: `<p>${esc(t('syncRotateDone', { n: num(r.verify.records), d: num(r.removedDevices) }))}</p>`, cancel: null });
      this.c.library.refresh();          // downloaded documents are no longer marked "in the cloud"
    } catch (e) {
      this.c.busy(false);
      const why = e.code === 'busy' ? t('syncRotBusy') : e.code === 'quota' ? t('syncRotQuota') : e.code === 'download_failed' ? t('syncRotDownloadFail') : t('syncStError', { c: e.code || 'error' });
      await this.c.dialog({ title: t('syncRotate'), html: `<p>${esc(why)}</p><p>${esc(t('syncRotSafe'))}</p>`, cancel: null });
    } finally { this._onProgress = null; lk.fill(0); this.render(); }
  }

  async newCode(kind) {
    const isFamily = kind === 'family';
    if (!isFamily) { const r = await this.c.dialog({ title: t('syncRecovery'), html: `<p>${esc(t('syncNewCodeAsk'))}</p>` }); if (!r.ok) return; }
    const code = SC.newRecoveryCode();
    if (!(await this._showCode(code, isFamily ? t('syncFamily') : t('syncCodeTitle'), isFamily ? t('syncFamilyBody') : t('syncCodeBody')))) return;
    try {
      const env = await SC.wrapWithCode(SC.unb64u(this.engine.conf.lk), code, kind);
      await api('envelope-put', { kind, data: env }, this.engine.conf.token);
      this.c.toast(t('saved'));
    } catch (e) { this.c.toast(t('syncStError', { c: e.code || 'error' }), 6000); }
  }

  async showConflicts() {
    const list = await this.engine.conflicts();
    const name = (k) => (k === 'kv:notes' ? t('syncKNotes') : k === 'kv:calendar' ? t('syncKCal') : k === 'kv:chats' ? t('syncKChats') : k === 'kv:work' ? t('syncKWork') : k === 'kv:write' ? t('syncKWrite') : k === 'kv:news' ? t('syncKNews') : k === 'kv:folders' ? t('syncKFolders') : k.startsWith('state:') ? t('syncKState') : t('syncKDoc'));
    const docTitle = (k) => { const d = this.c.library.docs.find((x) => x.id === k.slice(k.indexOf(':') + 1)); return d ? ' — ' + (d.title || d.name) : ''; };
    const text = (v) => { if (v == null) return ''; const s = typeof v === 'string' ? v : JSON.stringify(v); const div = document.createElement('div'); div.innerHTML = s.replace(/<(br|\/p|\/div|\/li)>/gi, '\n$&'); return (div.textContent || '').slice(0, 2000); };
    const html = `<p>${esc(t('syncConflictsBody'))}</p>` + list.map((c) => `<div class="sync-conf"><b>${esc(name(c.key) + (c.key.startsWith('kv:') ? '' : docTitle(c.key)))}</b> <small class="muted">${esc(ago(c.at))}${c.path ? ' · ' + esc(c.path) : ''}</small>` +
      (c.kind === 'kept-edited' ? `<p class="muted">${esc(t('syncConfKept'))}</p>` : c.kind === 'kept-local-file' ? `<p class="muted">${esc(t('syncConfFile'))}</p>` : `<p class="muted">${esc(t('syncConfMine'))}:</p><pre class="sync-conf-text">${esc(text(c.local))}</pre>`) + '</div>').join('');
    const r = await this.c.dialog({ title: t('syncConflicts', { n: num(list.length) }), html, ok: t('syncClear'), cancel: t('cancel') });
    if (r.ok) { await this.engine.clearConflicts(); this.render(); }
  }

  async turnOff() {
    const r = await this.c.dialog({ title: t('syncTurnOff'), html: `<p>${esc(t('syncOffAsk'))}</p>`, ok: t('syncTurnOff'), danger: true });
    if (!r.ok) return;
    await this.engine.turnOff();
    await this.c.library.vault.kvSet('syncOptOut', true).catch(() => {});   // v3.3: stays off on this device until turned on again here
    await this.checkServer();
  }

  async syncNow() {
    if (!this.c.online()) return this.c.toast(t('syncStOffline'));
    try { await this.engine.sync(); } catch (e) { this._lastErr = e.code || 'error'; }
    this.render();
  }

  // ------------------------------------------------------------------ documents that are only on the server
  /** Download before opening (called by the library). Throws with code 'offline' when there is no internet. */
  async download(id) {
    if (!this.engine || !this.engine.enabled) { const e = new Error('missing'); e.code = 'missing'; throw e; }
    if (!this.c.online()) { const e = new Error('offline'); e.code = 'offline'; throw e; }
    if (!this.engine.info) this.engine.info = await api('info', {}, this.engine.conf.token);
    return this.engine.download(id, (d, n) => this.c.busy(true, t('syncDownloading', { p: num(Math.round((d / n) * 100)) })));
  }

  /** Remove this device's copy of a document's files (kept in the cloud copy, checked first). */
  async release(id) {
    if (!this.engine || !this.engine.enabled) { const e = new Error('not_synced'); e.code = 'not_synced'; throw e; }
    if (!this.c.online()) { const e = new Error('offline'); e.code = 'offline'; throw e; }
    if (!this.engine.info) this.engine.info = await api('info', {}, this.engine.conf.token);
    // v3.5: this device's copy is the recovery copy until the migration to the central library has been checked
    const m = await this.c.library.vault.kvGet('sync:migration').catch(() => null);
    if (m && m.initial && !m.verifiedAt) { const e = new Error('not_synced'); e.code = 'not_synced'; throw e; }
    return this.engine.release(id);
  }

  // ------------------------------------------------------------------ v3.4.3 honest status, diagnostics, self-repair
  /** One word for the chip: local | notConn | envNeeded | up | down | synced | pending | err | offline | '' (hidden). */
  chipState() {
    const lib = this.c.library;
    const e = this.engine;
    const on = !!(e && e.enabled);
    if (!on) {
      if (!lib.active) return this.available ? 'notConn' : '';
      return this.available ? 'notConn' : 'local';
    }
    const st = e.state;
    if (st === 'syncing') return this.progress && this.progress.phase === 'push' ? 'up' : 'down';
    if (st === 'offline') return 'offline';
    if (st === 'error' || st === 'signin' || st === 'revoked') return 'err';
    const inf = e.info || this.serverInfo;
    if (inf && inf.accountEnvelope === false) return 'envNeeded';
    const last = (e.conf && e.conf.lastSync) || 0;
    if ((this.serverHead || 0) > ((e.conf && e.conf.cursor) || 0)) return 'down';   // v3.5: newer library on the server
    if (st === 'synced' && last && !(this.dirtyAt > last) && !(lib.dirty)) return 'synced';
    return 'pending';
  }

  // ------------------------------------------------------------------ v3.5 migration report (documents from any older version)
  /** Every document in this device's storage, and where it stands against the central library. Read-only. */
  async migration() {
    const e = this.engine, lib = this.c.library;
    if (!e || !e.enabled || !lib.vault) return null;
    const m = await lib.vault.kvGet('sync:migration').catch(() => null);
    const idx = e.idx || {};
    const rows = (await lib.vault.listDocs()).map((d) => {
      const ent = idx['doc:' + d.id];
      const status = d.damaged ? 'damaged' : d.remote ? 'cloud' : ent && ent.fgen === fgenOf(d) ? 'uploaded' : 'waiting';
      return { id: d.id, title: d.title || d.name || d.id, sha: d.sha256 || '', status, folder: d.folder || '' };
    });
    const bySha = new Map();
    for (const r of rows) if (r.sha) bySha.set(r.sha, [...(bySha.get(r.sha) || []), r.title]);
    const count = (k) => rows.filter((r) => r.status === k).length;
    return { m, rows, dups: [...bySha.values()].filter((l) => l.length > 1), counts: { uploaded: count('uploaded'), cloud: count('cloud'), waiting: count('waiting'), damaged: count('damaged') } };
  }
  /** After each finished run: once nothing waits, read the library back from the server (records + every piece). */
  async _afterRun() {
    const e = this.engine, lib = this.c.library;
    if (!e || !e.enabled || e.state !== 'synced' || this._verifying) return;
    try {
      let m = await lib.vault.kvGet('sync:migration').catch(() => null);
      if (m && m.verifiedAt) return;
      if (m && m.lastVerify && Date.now() - m.lastVerify < 60000) return;
      const r = await this.migration();
      if (!m) m = { startedAt: Date.now(), initial: r.counts.uploaded + r.counts.waiting };
      m.counts = r.counts;
      if (!r.counts.waiting) {
        this._verifying = true;
        const v = await e.verify();
        m.lastVerify = Date.now();
        m.verify = { records: v.records, ok: v.ok, pieces: v.pieces, missing: v.missingPieces, mismatched: v.mismatched.length };
        if (v.allGood) { m.verifiedAt = Date.now(); if (m.initial) this.c.toast(L3('mDone').replace('{n}', num(r.counts.uploaded)), 6000); }
      }
      await lib.vault.kvSet('sync:migration', m);
    } catch (_) { /* checked again after the next run */ } finally { this._verifying = false; }
  }

  /** Real numbers for Settings: what is here, what the server holds, what is waiting, what is left out and why. */
  async diagnostics() {
    const lib = this.c.library, e = this.engine;
    const docs = (lib.all || []).filter((d) => !d.binnedAt);
    const out = { local: docs.filter((d) => !d.damaged).length, damaged: docs.filter((d) => d.damaged).map((d) => d.title || d.name || d.id),
      connected: !!(e && e.enabled), server: this.available, cloud: null, objects: null, devices: null, up: null, down: null, notHere: docs.filter((d) => d.remote).length,
      last: e && e.conf ? e.conf.lastSync || 0 : 0, err: this._lastErr || '', errAt: this._lastErrAt || 0,
      offline: docs.filter((d) => !d.remote && !d.damaged).length, moving: e && e.running && this.progress ? `${this.progress.phase === 'push' ? '↑' : '↓'} ${num(this.progress.done)}/${num(this.progress.total)}` : '',
      head: this.serverHead, cursor: e && e.conf ? e.conf.cursor : null };
    try {   // folders: the folder records plus any folder a document names (older data)
      const fr = lib.vault ? await lib.vault.kvGet('folders').catch(() => null) : null;
      const paths = new Set(Object.values((fr && fr.items) || {}).map((f) => f.path).filter(Boolean));
      for (const d of docs) if (d.folder) paths.add(d.folder);
      out.folders = paths.size;
    } catch (_) { out.folders = null; }
    try {
      const info = await api('info', {}, e && e.conf ? e.conf.token : '');
      this.available = true; this.serverInfo = info;
      out.server = true; out.objects = info.objects ?? null; out.devices = info.devices ?? null;
    } catch (x) { if (x.code === 'sync_off') out.server = false; }
    if (out.connected) {
      const idx = e.idx || {};
      out.cloud = Object.keys(idx).filter((k) => k.startsWith('doc:')).length;
      out.up = docs.filter((d) => !d.damaged && !idx['doc:' + d.id]).length;
      out.localChanges = this.dirtyAt > out.last;
      try { const c = await api('changes', { since: e.conf.cursor || 0, limit: 1000 }, e.conf.token); out.down = (c.changes || []).filter((x) => !Object.values(idx).some((v) => v.oid === x.oid && v.ver >= x.ver)).length; } catch (_) { out.down = null; }
      out.head = out.head ?? (this.serverInfo && this.serverInfo.head);
      out.migration = await this.migration().catch(() => null);
    }
    return out;
  }

  async showDiagnostics() {
    const d = await this.diagnostics();
    const yn = (v) => (v === true ? L3('yes') : v === false ? L3('no') : '—');
    const n = (v) => (v == null ? '—' : num(v));
    const rows = [[L3('dServer'), yn(d.server)], [L3('dConn'), yn(d.connected)], [L3('dLocal'), n(d.local)], [L3('dCloud'), n(d.cloud)], [L3('dObjects'), n(d.objects)],
      [L3('dDevices'), n(d.devices)], [L3('dUp'), n(d.up)], [L3('dDown'), n(d.down)], [L3('dNotHere'), n(d.notHere)],
      [L3('dExcl'), d.damaged.length ? d.damaged.map((x) => `${x} — ${L3('damaged')}`).join(', ') : L3('none')],
      [L3('dLast'), d.last ? ago(d.last) : '—'], [L3('dErr'), d.err ? `${d.err}${d.errAt ? ' · ' + ago(d.errAt) : ''}` : L3('none')]];
    rows.splice(5, 0, [L3('dFolders'), n(d.folders)], [L3('dOffline'), n(d.offline)]);
    if (d.moving) rows.push([L3('dMoving'), d.moving]);
    if (d.connected) rows.push([L3('dHead'), `${n(d.head)} / ${n(d.cursor)}`]);
    let mig = '';
    const mg = d.migration;
    if (mg) {
      const m = mg.m || {};
      const mrows = [[L3('mFound'), n(mg.rows.length)], [L3('mUp'), n(mg.counts.uploaded + mg.counts.cloud)], [L3('mWait'), n(mg.counts.waiting)],
        [L3('dExcl'), n(mg.counts.damaged)], [L3('mVer'), m.verifiedAt ? `${L3('yes')} · ${ago(m.verifiedAt)}${m.verify ? ` · ${num(m.verify.pieces)} pieces` : ''}` : L3('no')]];
      if (mg.dups.length) mrows.push([L3('mDup'), mg.dups.map((l) => l.join(' = ')).join('; ')]);
      mig = `<h4>${esc(L3('mTitle'))}</h4><table class="host-t" id="sync-mig">${mrows.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(String(v))}</td></tr>`).join('')}</table>`
        + (mg.rows.length ? `<details><summary>${esc(L3('diag'))}</summary><table class="host-t" id="sync-mig-docs">${mg.rows.map((r) => `<tr data-st="${esc(r.status)}"><th>${esc(r.title)}${r.folder ? ` <small class="muted">📁 ${esc(r.folder)}</small>` : ''}</th><td>${esc(L3('s_' + r.status))}</td></tr>`).join('')}</table></details>` : `<p class="muted">${esc(L3('mNone'))}</p>`);
    }
    await this.c.dialog({ title: L3('dTitle'), html: `<table class="host-t" id="sync-diag">${rows.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(String(v))}</td></tr>`).join('')}</table>${mig}`, cancel: null });
    return d;
  }

  /** The chip was tapped: repair what can be repaired (connect this device, or add the password envelope), else details. */
  async chipTap() {
    const k = this.chipState();
    if (k === 'notConn') return this.connectHere();
    const e = this.engine, inf = e && (e.info || this.serverInfo);
    if (k === 'envNeeded' || (e && e.enabled && inf && inf.accountEnvelope === false)) return this.addEnvelope();   // even mid-run
    if (k === 'err' || k === 'offline') { const b = $('btn-settings'); if (b) return b.click(); } // the Settings line names the error
    return this.showDiagnostics();
  }

  /** This device is signed in but not connected (e.g. a remembered session, or sync switched on later): one password. */
  async connectHere() {
    const lib = this.c.library;
    const r = await this.c.dialog({ title: L3('connTitle'), html: `<p>${esc(L3('connBody'))}</p>`, ok: L3('connOk'), input: { type: 'password' } });
    if (!r.ok || !r.value) return 'cancelled';
    if (this.c.verifyPassword && !(await this.c.verifyPassword(r.value))) { this.c.toast(L3('wrong'), 6000); return 'wrong'; }
    if (!lib.active) {
      if (lib.exists) { if ((await lib.onPassword(r.value)) !== 'ok') { this.c.toast(L3('wrong'), 6000); return 'wrong'; } }
      else { await lib.onPassword(r.value); if (!(await lib.enable())) return 'no-library'; }
      if (this.ready) await this.ready;
    }
    await lib.vault.kvDel('syncOptOut').catch(() => {});
    const how = await this.autoConnect(r.value);
    await this.checkServer();
    this.c.toast(['connected', 'envelope-updated', 'created', 'joined'].includes(how) ? L3('done') : `${L3('err')}: ${how}`, 6000);
    this.soon(0);
    return how;
  }

  async addEnvelope() {
    const r = await this.c.dialog({ title: L3('envTitle'), html: `<p>${esc(L3('envBody'))}</p>`, ok: L3('connOk'), input: { type: 'password' } });
    if (!r.ok || !r.value) return 'cancelled';
    if (this.c.verifyPassword && !(await this.c.verifyPassword(r.value))) { this.c.toast(L3('wrong'), 6000); return 'wrong'; }
    await this.passwordChanged(r.value);
    await this.checkServer(); this.soon(0); // the next run refreshes the server info the chip reads
    this.c.toast(L3('done'), 5000);
    return 'ok';
  }

  _bind() {
    const on = (id, fn) => { const b = $(id); if (b) b.addEventListener('click', () => fn.call(this)); };
    on('btn-sync-on', this.enable); on('btn-sync-join', this.join); on('btn-sync-now', this.syncNow);
    on('btn-sync-devices', this.devices); on('btn-sync-add', this.addDevice);
    on('btn-sync-check', () => this.checkCode());
    on('btn-sync-code', () => this.newCode('recovery')); on('btn-sync-family', () => this.newCode('family'));
    on('btn-sync-off', this.turnOff); on('btn-sync-rotate', () => this.rotateKey()); on('btn-sync-conflicts', this.showConflicts);
    on('sync-chip', () => this.chipTap());
    on('btn-sync-diag', () => this.showDiagnostics());
    window.addEventListener('online', () => this._wake());
    window.addEventListener('focus', () => this._wake());
    window.addEventListener('pageshow', () => this._wake());
    document.addEventListener('visibilitychange', () => { if (!document.hidden) this._wake(); });
    for (const ev of ['pointerdown', 'keydown', 'wheel', 'touchstart']) window.addEventListener(ev, () => this._active(), { passive: true, capture: true });
  }
}
