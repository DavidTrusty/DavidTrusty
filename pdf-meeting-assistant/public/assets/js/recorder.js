// v2.7 meeting audio recording.
//  - Recording never starts by itself: it starts only from the Record button, after a confirmation that says what
//    will happen, and a red indicator with the running time stays on screen (on every screen of the app) until it is
//    stopped. Pause, resume, stop and delete are always available.
//  - The sound is kept ONLY on this device, encrypted in the library (vault entries 'rec:<id>:<n>', written every few
//    seconds while recording, so a crash loses at most the last seconds). It is not uploaded, not synced and not
//    sent to any AI or speech service. This app does not turn speech into text.
//  - Retention: each recording can be kept until deleted, or removed automatically after 7 / 30 / 90 days.
//  - While a recording is running the app does not lock itself from inactivity (the meeting would be cut off);
//    pressing Lock stops and saves the recording first, then locks.
import { t, num } from './i18n.js';
import { saveFile } from './scanner.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SLICE_MS = 5000, MAX_MS = 4 * 3600 * 1000;
const clock = (ms) => { const s = Math.floor(ms / 1000), p = (v) => String(v).padStart(2, '0'); return `${s >= 3600 ? Math.floor(s / 3600) + ':' : ''}${p(Math.floor(s / 60) % 60)}:${p(s % 60)}`; };
const when = (ms) => { try { return new Date(ms).toLocaleString(document.documentElement.lang === 'en' ? 'en-GB' : 'km-KH', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }); } catch (_) { return ''; } };
const b64 = (buf) => { const u = new Uint8Array(buf); let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); };
const unb64 = (s) => { const bin = atob(s), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; };

/** Which recordings have passed their retention time. Pure. */
export function expired(list, now = Date.now()) { return list.filter((r) => r.keepDays > 0 && now - r.at > r.keepDays * 86400000).map((r) => r.id); }

export class MeetingRecorder {
  /** c: {library, dialog, toast, actionSheet, activity(): marks the app as in use} */
  constructor(c) { this.c = c; this.list = []; this.loaded = false; this.cur = null; this.host = null; }
  get supported() { return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && typeof MediaRecorder !== 'undefined'); }
  get recording() { return !!this.cur; }
  get vault() { return this.c.library.vault; }

  async load() {
    if (!this.c.library.active) { this.list = []; this.loaded = false; return; }
    try { const v = await this.vault.kvGet('recs'); this.list = Array.isArray(v && v.list) ? v.list : []; this.loaded = true; } catch (_) { this.list = []; this.loaded = false; return; }
    for (const id of expired(this.list)) await this._remove(id);          // retention chosen by the user when it was recorded
  }
  drop() { this.list = []; this.loaded = false; }
  async _saveIndex() { await this.vault.kvSet('recs', { v: 1, list: this.list }); }
  async _remove(id) {
    const r = this.list.find((x) => x.id === id); if (!r) return;
    for (const k of await this.vault.kvKeys(`rec:${id}:`)) { try { await this.vault.kvDel(k); } catch (_) { /* already gone */ } }
    this.list = this.list.filter((x) => x.id !== id); await this._saveIndex();
  }

  // ------------------------------------------------------------------ recording
  async start() {
    if (this.cur) return;
    if (!this.supported) return this.c.dialog({ title: t('rcTitle'), html: `<p>${esc(t('rcUnsupported'))}</p>`, cancel: null });
    if (!this.loaded) await this.load();
    const r = await this.c.dialog({ title: t('rcTitle'), ok: t('rcStart'), html: `<div class="w-form"><p><b>${esc(t('rcConsent'))}</b></p><p class="muted">${esc(t('rcStartNote'))}</p>
      <label>${esc(t('rcName'))}<input type="text" id="rc-name" maxlength="200" placeholder="${esc(t('rcNamePh'))}"></label>
      <label>${esc(t('rcKeep'))}<select id="rc-keep"><option value="0">${esc(t('rcKeep0'))}</option>${[7, 30, 90].map((d) => `<option value="${d}">${esc(t('rcKeepN', { n: num(d) }))}</option>`).join('')}</select></label></div>` });
    if (!r.ok) return;
    const title = ($('rc-name').value || '').trim().slice(0, 200), keepDays = +$('rc-keep').value || 0;
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: false }); }
    catch (_) { return this.c.dialog({ title: t('rcTitle'), html: `<p>${esc(t('rcDenied'))}</p>`, cancel: null }); }
    const mime = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/ogg'].find((m) => { try { return MediaRecorder.isTypeSupported(m); } catch (_) { return false; } }) || '';
    let rec;
    try { rec = new MediaRecorder(stream, { ...(mime ? { mimeType: mime } : {}), audioBitsPerSecond: 32000 }); }
    catch (_) { stream.getTracks().forEach((x) => x.stop()); return this.c.dialog({ title: t('rcTitle'), html: `<p>${esc(t('rcUnsupported'))}</p>`, cancel: null }); }
    const id = 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const meta = { id, title: title || t('rcUntitled'), at: Date.now(), ms: 0, size: 0, mime: rec.mimeType || mime || 'audio/webm', keepDays, chunks: 0, done: false };
    const cur = { id, meta, rec, stream, t0: Date.now(), paused: 0, pausedAt: 0, q: Promise.resolve(), failed: false };
    this.cur = cur; this.list.unshift(meta);
    rec.ondataavailable = (e) => {
      if (!e.data || !e.data.size) return;
      const n = meta.chunks++; meta.size += e.data.size; if (this.cur === cur) meta.ms = this._elapsed();   // the last piece arrives after stop(), which has set the final length
      // chunks are written in order, encrypted, as they arrive
      cur.q = cur.q.then(async () => { await this.vault.kvSet(`rec:${id}:${n}`, { d: b64(await e.data.arrayBuffer()) }); await this._saveIndex(); }).catch(() => { cur.failed = true; });
    };
    rec.onerror = () => { this.stop(); };
    stream.getTracks().forEach((tr) => { tr.onended = () => { if (this.cur === cur) this.stop(); }; });     // microphone unplugged or permission withdrawn
    await this._saveIndex();
    rec.start(SLICE_MS);
    this._bar();
    cur.timer = setInterval(() => { this._tick(); if (this.c.activity) this.c.activity(); if (this._elapsed() > MAX_MS) this.stop(); }, 1000);
    this._tick(); this._render();
  }
  /** v3.1 audio time marks: tap "Mark" while recording; an optional note can be typed; playback jumps to each mark. */
  mark() {
    const c = this.cur; if (!c) return null;
    const ms = this._elapsed();
    const m = { ms, note: '' };
    c.meta.marks = [...(c.meta.marks || []), m].slice(-200);
    this._saveIndex().catch(() => {});
    this.c.toast(t('rcMarked', { t: clock(ms) }), 2500);
    // the note is optional and the recording keeps running while it is typed
    this.c.dialog({ title: t('rcMark') + ' ' + clock(ms), html: `<p class="muted">${esc(t('rcMarkNote'))}</p>`, input: { type: 'text' }, ok: t('save') }).then((r) => {
      if (r.ok && r.value) { m.note = String(r.value).trim().slice(0, 300); this._saveIndex().catch(() => {}); this._render(); }
    });
    return m;
  }
  /** v3.1: recordings whose name or mark notes contain the words (spaces ignored). */
  search(q) {
    const norm = (s) => String(s || '').toLowerCase().replace(/[\s\u200b\u200c\u200d]+/g, '');
    const k = norm(q); if (k.length < 2) return [];
    const out = [];
    for (const r of this.list) {
      const hit = norm(r.title).includes(k) ? null : (r.marks || []).find((m) => norm(m.note).includes(k));
      if (norm(r.title).includes(k) || hit) out.push({ id: r.id, title: r.title, where: hit ? 'mark' : 'title', snippet: hit ? clock(hit.ms) + ' — ' + hit.note : '', ms: hit ? hit.ms : 0 });
    }
    return out.slice(0, 20);
  }
  _elapsed() { const c = this.cur; if (!c) return 0; return (c.pausedAt || Date.now()) - c.t0 - c.paused; }
  pause() { const c = this.cur; if (!c || c.pausedAt) return; try { c.rec.pause(); } catch (_) { return; } c.pausedAt = Date.now(); this._tick(); }
  resume() { const c = this.cur; if (!c || !c.pausedAt) return; try { c.rec.resume(); } catch (_) { return; } c.paused += Date.now() - c.pausedAt; c.pausedAt = 0; this._tick(); }
  /** Stop and keep what was recorded. Resolves when the last piece is safely stored. */
  async stop() {
    const c = this.cur; if (!c) return null;
    this.cur = null; clearInterval(c.timer);
    c.meta.ms = (c.pausedAt || Date.now()) - c.t0 - c.paused;
    await new Promise((res) => { c.rec.onstop = res; try { if (c.rec.state !== 'inactive') c.rec.stop(); else res(); } catch (_) { res(); } setTimeout(res, 3000); });
    c.stream.getTracks().forEach((x) => { try { x.stop(); } catch (_) { /* ignore */ } });          // the microphone is released
    await c.q;
    c.meta.done = true;
    try { await this._saveIndex(); } catch (_) { c.failed = true; }
    const bar = $('rec-bar'); if (bar) bar.remove();
    if (c.failed) this.c.toast(t('rcSaveFailed'), 7000); else this.c.toast(t('rcSaved', { d: clock(c.meta.ms) }), 5000);
    this._render();
    return c.meta;
  }
  _bar() {
    let bar = $('rec-bar'); if (bar) bar.remove();
    bar = document.createElement('div'); bar.id = 'rec-bar'; bar.className = 'rec-bar'; bar.setAttribute('role', 'status'); bar.setAttribute('aria-live', 'off');
    bar.innerHTML = `<span class="rec-dot" aria-hidden="true"></span><b id="rec-state"></b><span id="rec-time">00:00</span>
      <button type="button" class="btn-secondary" id="rec-mark">◆ ${esc(t('rcMark'))}</button><button type="button" class="btn-secondary" id="rec-pause"></button><button type="button" class="btn-danger" id="rec-stop">■ ${esc(t('rcStop'))}</button>`;
    document.body.appendChild(bar);
    bar.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; if (b.id === 'rec-stop') this.stop(); else if (b.id === 'rec-mark') this.mark(); else if (b.id === 'rec-pause') { if (this.cur && this.cur.pausedAt) this.resume(); else this.pause(); } });
  }
  _tick() {
    const c = this.cur, bar = $('rec-bar'); if (!c || !bar) return;
    $('rec-time').textContent = clock(this._elapsed());
    $('rec-state').textContent = t(c.pausedAt ? 'rcPaused' : 'rcRecording');
    $('rec-pause').textContent = t(c.pausedAt ? 'rcResume' : 'rcPause');
    bar.classList.toggle('paused', !!c.pausedAt);
  }

  // ------------------------------------------------------------------ list, playback, export, delete
  async blob(id) {
    const r = this.list.find((x) => x.id === id); if (!r) return null;
    const parts = [];
    for (let i = 0; i < r.chunks; i++) { const c = await this.vault.kvGet(`rec:${id}:${i}`); if (c && c.d) parts.push(unb64(c.d)); }
    return parts.length ? new Blob(parts, { type: (r.mime || 'audio/webm').split(';')[0] }) : null;
  }
  mount(host) { this.host = host; this._render(); if (!this.loaded && this.c.library.active) this.load().then(() => this._render()); }
  _render() {
    const h = this.host; if (!h || !h.isConnected) return;
    const rows = this.list.map((r) => `<li class="w-row" data-rec="${esc(r.id)}"><span><b>${esc(r.title)}</b>${this.cur && this.cur.id === r.id ? ` <span class="lib-badge cl-restricted">${esc(t('rcRecording'))}</span>` : ''}</span>
      <small class="muted">${esc(when(r.at))} · ${esc(clock(r.ms))} · ${num(Math.max(1, Math.round(r.size / 1024)))} KB${r.marks && r.marks.length ? ' · ◆ ' + num(r.marks.length) : ''}${r.keepDays ? ' · ' + esc(t('rcKeepN', { n: num(r.keepDays) })) : ''}</small>
      ${this.cur && this.cur.id === r.id ? '' : `<button type="button" class="btn-secondary" data-rplay="${esc(r.id)}">▶ ${esc(t('rcPlay'))}</button><button type="button" class="btn-secondary" data-rmore="${esc(r.id)}">${esc(t('dMore'))}</button>`}</li>`).join('');
    h.innerHTML = `<div class="w-bar"><h3 class="w-grow">${esc(t('rcList'))} (${num(this.list.length)})</h3><button type="button" class="btn-secondary" id="rc-new"${this.cur ? ' disabled' : ''}>● ${esc(t('rcNew'))}</button></div>
      <p class="muted w-note">${esc(t('rcNote'))}</p>${rows ? `<ul class="w-list" id="rc-list">${rows}</ul>` : ''}`;
    h.onclick = async (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.id === 'rc-new') return this.start();
      if (b.dataset.rplay) return this.play(b.dataset.rplay);
      if (b.dataset.rmore) {
        const id = b.dataset.rmore, r = this.list.find((x) => x.id === id); if (!r) return;
        const k = await this.c.actionSheet(r.title, [['export', t('rcExport')], ['del', t('wDelete'), 'danger']], t('rcExportNote'));
        if (k === 'export') { const bl = await this.blob(id); if (bl) await saveFile(bl, `${r.title.replace(/[\\/:*?"<>|\u0000-\u001F]+/g, ' ').trim().slice(0, 70) || 'recording'}.${/mp4/.test(r.mime) ? 'm4a' : /ogg/.test(r.mime) ? 'ogg' : 'webm'}`); }
        if (k === 'del') { const q = await this.c.dialog({ title: t('wDelete'), html: `<p>${esc(t('rcDeleteAsk', { name: r.title }))}</p>`, ok: t('wDelete'), danger: true }); if (q.ok) { await this._remove(id); this._render(); } }
      }
    };
  }
  async play(id, startMs = 0) {
    const r = this.list.find((x) => x.id === id), bl = await this.blob(id);
    if (!r || !bl) return this.c.toast(t('rcEmpty'), 5000);
    const url = URL.createObjectURL(bl);
    const marks = (r.marks || []).map((m) => `<li><button type="button" class="link-btn" data-seek="${m.ms}">◆ ${esc(clock(m.ms))}</button> ${esc(m.note || '')}</li>`).join('');
    const p = this.c.dialog({ title: r.title, cancel: null, ok: t('wClose'), html: `<p class="muted">${esc(when(r.at))} · ${esc(clock(r.ms))}</p><audio id="rc-audio" controls preload="metadata" src="${url}" style="width:100%"></audio>${marks ? `<h4>${esc(t('rcMarks'))}</h4><ol class="rc-marks" id="rc-marks">${marks}</ol>` : ''}` });
    const body = $('dialog-body'), au = $('rc-audio');
    const seek = (ms) => { if (!au) return; const go = () => { try { au.currentTime = ms / 1000; au.play().catch(() => {}); } catch (_) { /* ignore */ } }; if (au.readyState >= 1) go(); else au.addEventListener('loadedmetadata', go, { once: true }); };
    if (body) body.onclick = (e) => { const b = e.target.closest('[data-seek]'); if (b) seek(+b.dataset.seek); };
    if (startMs) seek(startMs);
    await p;
    if (body) body.onclick = null;
    try { if (au) au.pause(); } catch (_) { /* ignore */ }
    URL.revokeObjectURL(url);
  }
}
