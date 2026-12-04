// v3.4 Global Intelligence Centre (មជ្ឈមណ្ឌលព័ត៌មានពិភពលោក) — «ព័ត៌មានប្រចាំថ្ងៃ».
//  - Reads the edition the SERVER generated once this morning (api/news.php). Opening the page costs nothing: no AI
//    call is made by viewing, on any device.
//  - Every story comes from public news feeds; its links, outlets and dates are the feeds' own. Khmer text is the
//    AI summary of those items, marked as such. Nothing here is sent to news providers.
//  - Bookmarks, notes, followed topics, reading history and reading preferences are kept in the encrypted library
//    (kv 'news') and synchronised with the account; without the library they stay on this device only.
//  - News is never mixed with library documents: «Ask AI» on a story sends only that story and its sources.
import { t, num, getLang } from './i18n.js';
import * as SP from './speak.js';
import * as N from './newscore.js';
import { renderMarkdown } from './panel.js';
import { docx, fileName } from './writecore.js';
import { saveFile } from './scanner.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeUrl = (u) => (/^https?:\/\//i.test(String(u || '')) ? String(u) : '#');
const CACHE = 'mas.news.last';           // the last edition, for reading offline (public news only — never documents)
const LOCAL = 'mas.news.data';           // bookmarks/preferences when the library is off (this device only)
const POLL_MS = 10 * 60 * 1000;
// v3.4.1: neutral category illustrations (clearly labelled — never presented as a photograph of the event)
const CAT_ICON = { top: 'i-news', politics: 'i-chat', security: 'i-warn', economy: 'i-answers', cambodia: 'i-home', governance: 'i-library', law: 'i-doc', science: 'i-target', environment: 'i-sync' };

export class NewsCentre {
  /** c: {library, postJson, dialog, toast, actionSheet, importFiles(files), online(), setNav, open()} */
  constructor(c) {
    this.c = c;
    this.data = N.normData(null);
    this.ed = null; this.status = null; this.breaking = { items: [] }; this.isToday = false; this.now = Math.floor(Date.now() / 1000);
    this.view = 'today';                  // today | archive | story (v3.4.1 full article page)
    this.cur = null;                      // story shown on the article page
    this.f = { cat: 'all', q: '', country: '', followed: false };
    this.open1 = new Set();               // expanded stories
    this.asks = new Map();                // story id → [{q, a, refs, unc}]
    this.audio = null;                    // {queue, i, id}
    this.seenBreaking = new Set();
    this.loadedAt = 0;
    this._bind();
  }
  get isOpen() { return !!$('nview') && !$('nview').hidden; }
  get lang() { return this.data.prefs.lang === 'en' ? 'en' : (getLang() === 'en' ? 'en' : 'km'); }

  async open(o = {}) {
    $('nview').hidden = false;
    document.getElementById('app').classList.add('view-news');
    if (!$('nw-root')) this._shell();
    await this.loadData();
    if (o.archive) this.view = 'archive';
    this.render();
    await this.refresh(false);
    this._startPoll();
  }
  close() {
    if ($('nview')) $('nview').hidden = true;
    document.getElementById('app')?.classList.remove('view-news');
  }
  /** The app was locked: forget what was shown, stop reading aloud. */
  drop() { this.stopAudio(); this.asks.clear(); if (this.isOpen) this.close(); }

  // ------------------------------------------------------------------ personal data (synced)
  async loadData() {
    let v = null;
    const lib = this.c.library;
    try { if (lib && lib.active && lib.vault) v = await lib.vault.kvGet('news'); } catch (_) { v = null; }
    if (!v) { try { v = JSON.parse(localStorage.getItem(LOCAL) || 'null'); } catch (_) { v = null; } }
    this.data = N.normData(v);
  }
  /** Replace with the synchronised value from another device (called by the sync engine). */
  setData(v) { this.data = N.normData(v); if (this.isOpen) this.render(); }
  async save() {
    this.data.read = N.trimRead(this.data.read, Math.floor(Date.now() / 1000));
    const lib = this.c.library;
    try {
      if (lib && lib.active && lib.vault) { await lib.vault.kvSet('news', this.data); if (lib.markKvDirty) lib.markKvDirty('news'); if (this.c.saved) this.c.saved(); }
      else localStorage.setItem(LOCAL, JSON.stringify(this.data));
    } catch (_) { /* not fatal: kept in memory */ }
  }

  // ------------------------------------------------------------------ loading from the server
  async refresh(manualCheck) {
    this._setBusy(true);
    try {
      if (manualCheck) {
        const r = await this.c.postJson('api/news.php', { action: 'refresh' });
        if (r && r.breaking) this.breaking = r.breaking;
        if (r && r.skipped) this.c.toast(t('nwCheckedRecently', { n: num(Math.ceil((r.retry_after || 60) / 60)) }), 5000);
        else if (r && r.result) this.c.toast(r.result.new ? t('nwNewFound', { n: num(r.result.new) }) : t('nwNoNew'), 5000);
      }
      const r = await this.c.postJson('api/news.php', { action: 'today' });
      this.ed = r.edition || null; this.isToday = !!r.is_today; this.status = r.status || null; this.breaking = r.breaking || { items: [] }; this.now = r.now || Math.floor(Date.now() / 1000);
      this.loadedAt = Date.now(); this.offline = false;
      try { if (this.ed) localStorage.setItem(CACHE, JSON.stringify({ ed: this.ed, status: this.status, breaking: this.breaking, at: Date.now() })); } catch (_) { /* storage full: fine */ }
      this._notifyBreaking();
    } catch (e) {
      if (e && e.code === 'news_off') this.c.toast(t('nwOffShort'), 6000);
      // offline or server error: the last edition kept on this device, with its real date
      if (!this.ed) { try { const c = JSON.parse(localStorage.getItem(CACHE) || 'null'); if (c) { this.ed = c.ed; this.status = c.status; this.breaking = c.breaking || { items: [] }; this.isToday = false; } } catch (_) { /* none */ } }
      this.offline = true;
    } finally { this._setBusy(false); }
    if (this.isOpen) this.render();
    if (this.c.onHome) this.c.onHome();
  }
  _setBusy(on) { const b = $('nw-refresh'); if (b) { b.disabled = on; b.classList.toggle('spin', on); } }

  async loadEdition(date) {
    try {
      const r = await this.c.postJson('api/news.php', { action: 'edition', date });
      this.ed = r.edition; this.isToday = this.status && date === this.status.today; this.view = 'today'; this.open1.clear();
      this.render(); $('nw-root').scrollTo?.({ top: 0 });
    } catch (e) { this.c.toast(t('nwLoadFail'), 5000); }
  }

  // ------------------------------------------------------------------ rendering
  _shell() {
    $('nview').innerHTML = `<div class="nw-root" id="nw-root">
      <header class="nw-head">
        <div class="nw-titles"><h2 id="n-title">${esc(t('nwTitle'))}</h2><p class="nw-sub">${esc(t('nwSub'))}</p></div>
        <div class="nw-headbtns">
          <button type="button" class="btn-secondary" id="nw-play"><svg><use href="#i-speak"/></svg><span>${esc(t('nwListen'))}</span></button>
          <button type="button" class="btn-secondary" id="nw-refresh" title="${esc(t('nwCheck'))}"><svg><use href="#i-sync"/></svg><span>${esc(t('nwCheck'))}</span></button>
          <button type="button" class="btn-secondary" id="nw-archive"><svg><use href="#i-calendar"/></svg><span>${esc(t('nwArchive'))}</span></button>
          <button type="button" class="icon-btn" id="nw-menu" aria-label="${esc(t('nwMore'))}"><svg><use href="#i-dots"/></svg></button>
        </div>
      </header>
      <div id="nw-body"></div>
    </div>
    <div class="nw-audio" id="nw-audio" hidden>
      <button type="button" class="icon-btn" id="nw-a-prev" aria-label="${esc(t('nwPrev'))}"><svg><use href="#i-chevron-left"/></svg></button>
      <button type="button" class="btn-primary" id="nw-a-pause"></button>
      <button type="button" class="icon-btn" id="nw-a-next" aria-label="${esc(t('nwNext'))}"><svg><use href="#i-chevron-right"/></svg></button>
      <span class="nw-a-info" id="nw-a-info"></span>
      <label class="nw-a-rate">${esc(t('nwSpeed'))} <select id="nw-a-rate">${[0.75, 0.85, 0.95, 1.1, 1.25, 1.4].map((r) => `<option value="${r}">${r}×</option>`).join('')}</select></label>
      <button type="button" class="icon-btn" id="nw-a-stop" aria-label="${esc(t('speakStop'))}"><svg><use href="#i-close"/></svg></button>
    </div>`;
  }

  render() {
    if (!$('nw-body')) this._shell();
    const L = this.lang;
    if (this.view === 'archive') return this._renderArchive();
    if (this.view === 'story') return this._renderStory();
    const e = this.ed, st = this.status;
    const fr = N.freshness(e, st, this.now);
    let h = '';
    // what this edition is and how fresh
    if (e) {
      h += `<div class="nw-edline"><span class="nw-date">${esc(N.dateLong(e.date, L))}</span>
        <span class="nw-fresh ${fr.kind === 'today' ? 'ok' : 'old'}">${esc(fr.kind === 'today' ? t('nwFreshToday') : t('nwFreshOld'))}</span>
        <span class="muted">${esc(t('nwUpdated'))} ${esc(N.timeOf(e.updated_at || e.generated_at, L))}${st && st.next ? ' · ' + esc(t('nwNextBrief')) + ' ' + esc(N.whenOf(st.next, this.now, L)) : ''}${this.offline ? ' · ' + esc(t('nwOfflineCopy')) : ''}</span></div>`;
    }
    h += this._notices(fr);
    h += this._renderBreaking();
    if (!e) { $('nw-body').innerHTML = h + `<div class="nw-empty"><p>${esc(st && !st.enabled ? t('nwOffLong') : t('nwNoneYet'))}</p></div>`; return; }
    // v3.4.1: the featured story (the overview's lead, else the first main story) with a large photograph
    const hidden0 = new Set(this.data.prefs.cats);
    const plain = this.f.cat === 'all' && !this.f.q && !this.f.followed;
    const lead = plain ? (e.stories.find((s) => e.overview && s.id === e.overview.lead_id && !hidden0.has(s.cat)) || e.stories.find((s) => s.top && !hidden0.has(s.cat))) : null;
    if (lead) h += `<div class="nw-featured">${this._card(lead, e, 'feature')}</div>`;
    if (e.overview) h += this._renderOverview(e);
    // tools: reading mode, categories, search, followed
    const counts = {}; for (const s of e.stories) counts[s.cat] = (counts[s.cat] || 0) + 1;
    const hidden = new Set(this.data.prefs.cats);
    h += `<div class="nw-tools">
      <div class="seg nw-mode" role="group"><button type="button" data-mode="quick" class="${this.data.prefs.mode === 'quick' ? 'on' : ''}">${esc(t('nwQuick'))}</button><button type="button" data-mode="detail" class="${this.data.prefs.mode === 'detail' ? 'on' : ''}">${esc(t('nwDetail'))}</button></div>
      <input type="search" id="nw-q" class="nw-q" placeholder="${esc(t('nwFilterPh'))}" value="${esc(this.f.q)}" autocomplete="off" enterkeyhint="search">
      <label class="k-check"><input type="checkbox" id="nw-followed"${this.f.followed ? ' checked' : ''}> ${esc(t('nwFollowedOnly'))}</label>
    </div>
    <div class="nw-cats" role="tablist">${['all', ...N.CATS].filter((c) => c === 'all' || (counts[c] && !hidden.has(c))).map((c) => `<button type="button" role="tab" class="nw-chip cat-${c}${this.f.cat === c ? ' on' : ''}" data-cat="${c}">${esc(t('nwCat_' + c))}${c !== 'all' ? ` <b>${num(counts[c])}</b>` : ''}</button>`).join('')}</div>`;
    const visible = e.stories.filter((s) => !hidden.has(s.cat) || this.f.cat === s.cat);
    const list = N.filterStories(visible, this.f, this.data.follow);
    const main = list.filter((s) => s.top && (!lead || s.id !== lead.id)), more = list.filter((s) => !s.top);
    // v3.4.1: main stories as large photo cards; the others by category, as compact cards with a thumbnail
    if (main.length) h += `<h3 class="nw-sec">${esc(t('nwTopStories'))}</h3><div class="nw-list nw-grid">${main.map((s) => this._card(s, e, 'large')).join('')}</div>`;
    if (more.length) {
      h += `<h3 class="nw-sec">${esc(t('nwMoreStories'))}</h3>`;
      for (const c of N.CATS) {
        const inCat = more.filter((s) => s.cat === c);
        if (inCat.length) h += `<section class="nw-catsec cat-${c}"><h4 class="nw-cath"><span class="nw-cat cat-${c}">${esc(t('nwCat_' + c))}</span></h4><div class="nw-list nw-small">${inCat.map((s) => this._card(s, e, 'small')).join('')}</div></section>`;
      }
    }
    if (!list.length) h += `<p class="muted nw-none">${esc(t('nwNoMatch'))}</p>`;
    h += `<p class="nw-foot muted">${esc(t('nwFootNote', { n: num(e.sources_ok || 0), m: num(e.sources_total || 0) }))}</p>`;
    $('nw-body').innerHTML = h;
  }

  _notices(fr) {
    const st = this.status || {};
    const out = [];
    if (st.enabled === false) out.push(['warn', t('nwOffLong')]);
    else if (fr.kind === 'old' && fr.failed) out.push(['warn', t('nwFailed', { d: N.dateLong(this.ed.date, this.lang) })]);
    else if (fr.kind === 'old' && st.morning && ['waiting', 'pending', 'running'].includes(st.morning.status)) out.push(['info', t('nwPending', { d: N.dateLong(this.ed.date, this.lang), t: N.timeOf(st.next, this.lang) })]);
    else if (fr.kind === 'old') out.push(['info', t('nwOlder', { d: N.dateLong(this.ed.date, this.lang) })]);
    if (this.ed && this.ed.status === 'headlines') out.push(['info', t('nwHeadlinesOnly')]);
    if (this.ed && this.ed.status === 'partial') out.push(['info', t('nwPartial')]);
    return out.map(([k, m]) => `<div class="nw-notice ${k}" role="status">${esc(m)}</div>`).join('');
  }

  _renderBreaking() {
    const items = (this.breaking && this.breaking.items) || [];
    if (!items.length) return '';
    const L = this.lang;
    return `<section class="nw-breaking" aria-label="${esc(t('nwBreaking'))}"><h3>${esc(t('nwBreaking'))}<span class="muted"> · ${esc(t('nwChecked'))} ${esc(N.timeOf(this.breaking.checked_at, L))}</span></h3>
      ${items.slice(0, 5).map((s) => `<article class="nw-bitem ${esc(s.state || '')}" data-id="${esc(s.id)}" data-br="1">
        <span class="nw-blabel ${esc(s.state || '')}">${esc(t('nwState_' + (s.state || 'new')))}</span>
        <b class="nw-bh">${esc(N.headline(s, L))}</b>
        <span class="muted">${esc(N.whenOf(s.updated_at || s.last_ts, this.now, L))} · ${esc(t('nwOutlets', { n: num(s.outlets) }))}</span>
        ${s.km ? `<p>${esc(s.km.quick)}</p>` : `<p class="muted">${esc(t('nwNoSummary'))}</p>`}
        <div class="nw-src-inline">${s.sources.map((x) => `<a href="${esc(safeUrl(x.link))}" target="_blank" rel="noopener noreferrer">${esc(x.name)}</a>`).join(' · ')}</div>
      </article>`).join('')}</section>`;
  }

  _renderOverview(e) {
    const ov = e.overview, L = this.lang;
    const byId = new Map(e.stories.map((s) => [s.id, s]));
    const link = (id) => { const s = byId.get(id); return s ? `<button type="button" class="link-btn nw-goto" data-goto="${esc(id)}">${esc(N.headline(s, L))}</button>` : ''; };
    const para = (k, v) => (v ? `<div class="nw-ov-part"><h4>${esc(t('nwOv_' + k))}</h4><p>${esc(v)}</p></div>` : '');
    return `<section class="nw-overview" id="nw-overview">
      <h3>${esc(t('nwOverview'))}</h3>
      <div class="nw-ov-lead"><h4>${esc(t('nwOv_lead'))}</h4><p>${esc(ov.lead)}</p>${ov.lead_id ? `<p class="nw-ov-ref">${link(ov.lead_id)}</p>` : ''}</div>
      ${ov.key_ids.length ? `<div class="nw-ov-part"><h4>${esc(t('nwOv_key'))}</h4><ol class="nw-ov-key">${ov.key_ids.map((id) => `<li>${link(id)}</li>`).join('')}</ol></div>` : ''}
      ${ov.overnight.length ? `<div class="nw-ov-part"><h4>${esc(t('nwOv_overnight'))}</h4><ul>${ov.overnight.map((p) => `<li>${esc(p.text)}</li>`).join('')}</ul></div>` : ''}
      ${para('diplomacy', ov.diplomacy)}${para('economy', ov.economy)}${para('risks', ov.risks)}${para('cambodia', ov.cambodia)}
      ${ov.watch.length ? `<div class="nw-ov-part"><h4>${esc(t('nwOv_watch'))}</h4><ul>${ov.watch.map((p) => `<li>${esc(p.text)}${p.when ? ` <span class="muted">(${esc(p.when)})</span>` : ''}</li>`).join('')}</ul></div>` : ''}
      <p class="nw-ai-note muted">${esc(t('nwAiNote'))}</p>
    </section>`;
  }

  // ------------------------------------------------------------------ v3.4.1 pictures
  /** Address of a cached news picture (served only to signed-in users by this server). */
  imgSrc(id, size) { return this.c.imgSrc ? this.c.imgSrc(id, size) : `api/news-img.php?id=${encodeURIComponent(id)}&s=${size}`; }
  /** The story's photograph with its credit, or (when allowed) a labelled category illustration. */
  _figure(s, variant) {
    const im = s.image;
    const size = variant === 'small' ? 't' : 'f';
    if (im && /^[a-f0-9]{40}$/.test(im.id || '')) {
      const ratio = im.w && im.h ? ` width="${+im.w}" height="${+im.h}"` : '';
      return `<figure class="nw-fig ${variant}"><button type="button" class="nw-figbtn" data-story="${esc(s.id)}" aria-label="${esc(t('nwOpenStory'))}"><img class="nw-photo" src="${esc(this.imgSrc(im.id, size))}" alt=""${ratio} loading="${variant === 'feature' ? 'eager' : 'lazy'}" decoding="async" data-cat="${esc(s.cat)}"></button>
        ${variant === 'small' ? '' : `<figcaption class="nw-credit">${esc(t('nwPhotoCredit', { s: im.credit || '' }))}${im.link ? ` · <a href="${esc(safeUrl(im.link))}" target="_blank" rel="noopener noreferrer">${esc(t('nwPhotoSource'))}</a>` : ''}</figcaption>`}</figure>`;
    }
    return variant === 'small' ? '' : this._illus(s.cat, variant);
  }
  /** Small archive picture: the cached thumbnail, or a small labelled illustration. */
  _thumb(id, cat) {
    if (/^[a-f0-9]{40}$/.test(id || '')) return `<span class="nw-thumb"><img class="nw-photo" src="${esc(this.imgSrc(id, 't'))}" alt="" loading="lazy" decoding="async" data-cat="${esc(cat || 'top')}"></span>`;
    return `<span class="nw-thumb nw-illus cat-${esc(cat || 'top')}" role="img" aria-label="${esc(t('nwIllus'))}"><svg aria-hidden="true"><use href="#${CAT_ICON[cat] || 'i-news'}"/></svg></span>`;
  }
  _illus(cat, variant) {
    return `<figure class="nw-fig ${variant} nw-illus cat-${esc(cat)}" role="img" aria-label="${esc(t('nwIllus'))}"><span class="nw-illus-art" aria-hidden="true"><svg><use href="#${CAT_ICON[cat] || 'i-news'}"/></svg></span><span class="nw-illus-label">${esc(t('nwIllusShort'))}</span></figure>`;
  }

  _card(s, e, variant = 'large') {
    const L = this.lang, km = s.km, open = this.open1.has(s.id) || this.data.prefs.mode === 'detail';
    const mark = !!this.data.marks[s.id], read = !!this.data.read[s.id], note = this.data.notes[s.id];
    const pub = s.last_ts ? N.whenOf(s.last_ts, this.now, L) : t('nwNotGiven');
    const showKm = km && L === 'km';
    let h = `<article class="nw-card v-${variant}${read ? ' read' : ''}${s.top ? ' top' : ''}${s.image ? ' has-photo' : ''}" data-id="${esc(s.id)}" id="nw-s-${esc(s.id)}">
      ${this._figure(s, variant)}
      <div class="nw-cbody">
      <div class="nw-meta"><span class="nw-cat cat-${esc(s.cat)}">${esc(t('nwCat_' + s.cat))}</span>
        <span>${esc(t('nwPublished'))} ${esc(pub)}</span>${km && km.event_date ? `<span>· ${esc(t('nwEventDate'))} ${esc(N.dateShort(km.event_date, L))}</span>` : ''}
        <span>· ${esc(t('nwOutlets', { n: num(s.outlets) }))}</span>${s.outlets < 2 ? `<span class="nw-single">${esc(t('nwSingle'))}</span>` : ''}</div>
      <h3 class="nw-h"><button type="button" class="nw-hlink" data-story="${esc(s.id)}">${esc(showKm ? km.headline : s.title)}</button></h3>
      ${showKm ? `<p class="nw-orig" lang="en">${esc(s.title)}</p>` : ''}
      ${showKm ? `<p class="nw-quick">${esc(km.quick)}</p>` : (km ? '' : `<p class="nw-nosum muted">${esc(t('nwNoSummary'))}</p>`)}
      ${!showKm && s.sources[0] && s.sources[0].snippet ? `<p class="nw-quick" lang="en">${esc(s.sources[0].snippet)}</p>` : ''}`;
    if (open) h += this._detail(s, e);
    h += `<div class="nw-acts">
        ${km ? `<button type="button" class="btn-secondary nw-more" data-act="toggle" aria-expanded="${open}">${esc(open ? t('nwLess') : t('nwReadMore'))}</button>` : ''}
        <button type="button" class="icon-btn" data-act="speak" aria-label="${esc(t('nwListenStory'))}" title="${esc(t('nwListenStory'))}"><svg><use href="#i-speak"/></svg></button>
        <button type="button" class="btn-secondary" data-act="ask"${km ? '' : ' disabled'}><svg><use href="#i-chat"/></svg><span>${esc(t('nwAsk'))}</span></button>
        <button type="button" class="icon-btn${mark ? ' on' : ''}" data-act="mark" aria-pressed="${mark}" aria-label="${esc(t('nwBookmark'))}" title="${esc(t('nwBookmark'))}"><svg><use href="#i-bookmark"/></svg></button>
        <button type="button" class="icon-btn" data-act="menu" aria-label="${esc(t('nwMore'))}"><svg><use href="#i-dots"/></svg></button>
      </div>
      ${note && note.text ? `<p class="nw-mynote"><b>${esc(t('nwMyNote'))}:</b> ${esc(note.text)}</p>` : ''}
    </div></article>`;
    return h;
  }

  /** v3.4.1 full article page: photograph, Khmer headline, summary, facts, analysis, implications, sources, related. */
  _renderStory() {
    const e = this.ed, s = this.cur && this.story(this.cur);
    if (!s) { this.view = 'today'; return this.render(); }
    const L = this.lang, km = s.km, showKm = km && L === 'km';
    const mark = !!this.data.marks[s.id];
    const pub = s.last_ts ? N.whenOf(s.last_ts, this.now, L) : t('nwNotGiven');
    $('nw-body').innerHTML = `<article class="nw-page" data-id="${esc(s.id)}">
      <div class="nw-arch-head"><button type="button" class="btn-secondary" id="nw-sback">‹ ${esc(t('nwBackBrief'))}</button></div>
      ${this._figure(s, 'article')}
      <div class="nw-meta"><span class="nw-cat cat-${esc(s.cat)}">${esc(t('nwCat_' + s.cat))}</span><span>${esc(t('nwPublished'))} ${esc(pub)}</span>
        ${e ? `<span>· ${esc(t('nwEdition'))} ${esc(N.dateShort(e.date, L))}</span>` : ''}<span>· ${esc(t('nwOutlets', { n: num(s.outlets) }))}</span></div>
      <h2 class="nw-ph">${esc(showKm ? km.headline : s.title)}</h2>
      ${showKm ? `<p class="nw-orig" lang="en">${esc(s.title)}</p>` : ''}
      ${showKm ? `<p class="nw-lede">${esc(km.quick)}</p>` : (s.sources[0] && s.sources[0].snippet ? `<p class="nw-lede" lang="en">${esc(s.sources[0].snippet)}</p>` : `<p class="muted">${esc(t('nwNoSummary'))}</p>`)}
      <div class="nw-acts">
        <button type="button" class="btn-secondary" data-act="speak"><svg><use href="#i-speak"/></svg><span>${esc(t('nwListenStory'))}</span></button>
        <button type="button" class="btn-secondary" data-act="ask"${km ? '' : ' disabled'}><svg><use href="#i-chat"/></svg><span>${esc(t('nwAsk'))}</span></button>
        <button type="button" class="btn-secondary${mark ? ' on' : ''}" data-act="mark" aria-pressed="${mark}"><svg><use href="#i-bookmark"/></svg><span>${esc(t('nwBookmark'))}</span></button>
        <button type="button" class="icon-btn" data-act="menu" aria-label="${esc(t('nwMore'))}"><svg><use href="#i-dots"/></svg></button>
      </div>
      ${this._detail(s, e || { stories: [] })}
    </article>`;
    this.markRead(s.id);
  }
  openStory(id) {
    if (!this.story(id)) return;
    this._backTo = this.view === 'story' ? this._backTo : id;
    this.view = 'story'; this.cur = id;
    this.render();
    const v = $('nview'); if (v) v.scrollTop = 0;
    window.scrollTo?.({ top: 0 });
  }

  _detail(s, e) {
    const km = s.km, L = this.lang;
    if (!km) return this._sources(s);
    const sec = (k, v, cls = '') => (v ? `<section class="nw-part ${cls}"><h4>${esc(t('nwPart_' + k))}</h4>${v.split(/\n+/).map((p) => `<p>${esc(p)}</p>`).join('')}</section>` : '');
    const who = [['countries', km.countries], ['orgs', km.orgs], ['people', km.people]].filter(([, v]) => v.length)
      .map(([k, v]) => `<div><b>${esc(t('nwWho_' + k))}:</b> ${v.map(esc).join(' · ')}</div>`).join('');
    const rel = N.related(s, e.stories).map((r) => `<li><button type="button" class="link-btn nw-goto" data-goto="${esc(r.id)}">${esc(N.headline(r, L))}</button></li>`).join('');
    const tops = N.topicsOf(s);
    return `<div class="nw-detail">
      ${L === 'km' ? `<section class="nw-part"><h4>${esc(t('nwPart_detail'))}</h4>${(km.detail || km.quick).split(/\n+/).map((p) => `<p>${esc(p)}</p>`).join('')}</section>` : ''}
      ${km.facts.length ? `<section class="nw-part nw-facts"><h4>${esc(t('nwPart_facts'))}</h4><ul>${km.facts.map((f) => `<li>${esc(f.text)} ${f.refs.map((n) => `<a class="nw-ref" href="#nw-src-${esc(s.id)}-${n}">[${num(n)}]</a>`).join('')}</li>`).join('')}</ul></section>` : ''}
      ${who ? `<section class="nw-part nw-who"><h4>${esc(t('nwPart_who'))}</h4>${who}</section>` : ''}
      ${sec('background', km.background, 'analysis')}${sec('why', km.why, 'analysis')}${sec('implications', km.implications, 'analysis')}${sec('cambodia', km.cambodia, 'analysis kh')}
      ${km.uncertainty ? `<section class="nw-part nw-unc"><h4>${esc(t('nwPart_uncertainty'))}</h4><p>${esc(km.uncertainty)}</p></section>` : ''}
      <p class="nw-analysis-note muted">${esc(t('nwAnalysisNote'))}</p>
      ${this._sources(s)}
      ${tops.length ? `<div class="nw-topics">${tops.map((x) => `<button type="button" class="nw-topic${this.data.follow[x] ? ' on' : ''}" data-topic="${esc(x)}">${this.data.follow[x] ? '✓ ' : '+ '}${esc(x)}</button>`).join('')}</div>` : ''}
      ${rel ? `<section class="nw-part"><h4>${esc(t('nwRelated'))}</h4><ul class="nw-rel">${rel}</ul></section>` : ''}
      ${this._askLog(s)}
    </div>`;
  }

  _sources(s) {
    const L = this.lang;
    return `<section class="nw-part nw-sources"><h4>${esc(t('nwSources'))}</h4><ol>${s.sources.map((x) => `<li id="nw-src-${esc(s.id)}-${x.n}" value="${x.n}">
      <a href="${esc(safeUrl(x.link))}" target="_blank" rel="noopener noreferrer">${esc(x.name)} — <span lang="en">${esc(x.title)}</span></a>
      <span class="muted">${esc(x.ts ? N.whenOf(x.ts, this.now, L) : t('nwNotGiven'))}</span></li>`).join('')}</ol></section>`;
  }

  _askLog(s) {
    const log = this.asks.get(s.id) || [];
    if (!log.length) return '';
    return `<section class="nw-part nw-asklog"><h4>${esc(t('nwAsked'))}</h4>${log.map((x) => `<div class="nw-qa"><p class="nw-qq">${esc(x.q)}</p><div class="nw-qaa">${renderMarkdown(x.a)}</div>
      ${x.refs.length ? `<p class="muted">${esc(t('nwSources'))}: ${x.refs.map((n) => { const src = s.sources.find((y) => y.n === n); return src ? `<a href="${esc(safeUrl(src.link))}" target="_blank" rel="noopener noreferrer">[${num(n)}] ${esc(src.name)}</a>` : ''; }).join(' · ')}</p>` : ''}
      ${x.unc ? `<p class="nw-unc-s">${esc(x.unc)}</p>` : ''}</div>`).join('')}</section>`;
  }

  // ------------------------------------------------------------------ archive, search, bookmarks
  async _renderArchive() {
    const L = this.lang;
    const marks = Object.entries(this.data.marks).sort((a, b) => b[1].at - a[1].at);
    const fol = Object.keys(this.data.follow);
    $('nw-body').innerHTML = `<div class="nw-arch">
      <div class="nw-arch-head"><button type="button" class="btn-secondary" id="nw-back">‹ ${esc(t('nwBackToday'))}</button><h3>${esc(t('nwArchive'))}</h3></div>
      <form class="nw-search" id="nw-search">
        <input type="search" id="nw-sq" placeholder="${esc(t('nwSearchPh'))}" autocomplete="off" enterkeyhint="search">
        <select id="nw-scat"><option value="">${esc(t('nwAllCats'))}</option>${N.CATS.map((c) => `<option value="${c}">${esc(t('nwCat_' + c))}</option>`).join('')}</select>
        <input type="text" id="nw-scountry" placeholder="${esc(t('nwCountryPh'))}" autocomplete="off">
        <label>${esc(t('nwFrom'))} <input type="date" id="nw-sfrom"></label><label>${esc(t('nwTo'))} <input type="date" id="nw-sto"></label>
        <button type="submit" class="btn-primary">${esc(t('nwSearch'))}</button>
      </form>
      <div id="nw-sres"></div>
      ${fol.length ? `<section class="nw-part"><h4>${esc(t('nwFollowing'))}</h4><div class="nw-topics">${fol.map((x) => `<button type="button" class="nw-topic on" data-topic="${esc(x)}">✓ ${esc(x)}</button> <button type="button" class="link-btn" data-tsearch="${esc(x)}">${esc(t('nwSearch'))}</button>`).join(' ')}</div></section>` : ''}
      <section class="nw-part"><h4>${esc(t('nwBookmarks'))} (${num(marks.length)})</h4>${marks.length ? `<ul class="nw-marks">${marks.map(([id, b]) => `<li><button type="button" class="link-btn" data-open="${esc(b.date)}" data-sid="${esc(id)}">${esc(b.headline || b.title)}</button> <span class="muted">${esc(N.dateShort(b.date, L))} · ${esc(b.source)}</span> <a href="${esc(safeUrl(b.link))}" target="_blank" rel="noopener noreferrer">↗</a> <button type="button" class="link-btn danger" data-unmark="${esc(id)}">${esc(t('nwRemove'))}</button></li>`).join('')}</ul>` : `<p class="muted">${esc(t('nwNoBookmarks'))}</p>`}</section>
      <section class="nw-part"><h4>${esc(t('nwEditions'))}</h4><ul class="nw-dates" id="nw-dates"><li class="muted">…</li></ul></section>
    </div>`;
    try {
      const r = await this.c.postJson('api/news.php', { action: 'dates' });
      if (!$('nw-dates')) return;   // the reader left the archive while the list was loading
      $('nw-dates').innerHTML = (r.dates || []).map((d) => `<li class="nw-dli">${this._thumb(d.img, d.cat)}<div><button type="button" class="link-btn" data-open="${esc(d.date)}"><b>${esc(N.dateLong(d.date, L))}</b></button> <span class="muted">${esc(t('nwStories', { n: num(d.count) }))}${d.status !== 'ok' ? ' · ' + esc(t('nwStatus_' + d.status)) : ''}</span><br><span class="nw-dlead">${esc(d.lead)}</span></div></li>`).join('') || `<li class="muted">${esc(t('nwNoneYet'))}</li>`;
    } catch (_) { if ($('nw-dates')) $('nw-dates').innerHTML = `<li class="muted">${esc(t('nwLoadFail'))}</li>`; }
  }
  async _search(q, extra = {}) {
    const body = { action: 'search', q: q || '', cat: extra.cat || '', country: extra.country || '', from: extra.from || '', to: extra.to || '' };
    $('nw-sres').innerHTML = '<p class="muted">…</p>';
    try {
      const r = await this.c.postJson('api/news.php', body);
      const L = this.lang;
      if (!$('nw-sres')) return;
      $('nw-sres').innerHTML = r.results.length ? `<p class="muted">${esc(t('nwFound', { n: num(r.results.length) }))}</p><ul class="nw-marks nw-visual">${r.results.map((x) => `<li class="nw-dli">${this._thumb(x.img, x.cat)}<div><button type="button" class="link-btn" data-open="${esc(x.date)}" data-sid="${esc(x.id)}">${esc((L === 'km' && x.headline) || x.title)}</button> <span class="muted">${esc(N.dateShort(x.date, L))} · ${esc(t('nwCat_' + x.cat))}</span>${x.quick && L === 'km' ? `<br><span class="nw-dlead">${esc(x.quick)}</span>` : ''}</div></li>`).join('')}</ul>` : `<p class="muted">${esc(t('nwNoMatch'))}</p>`;
    } catch (_) { if ($('nw-sres')) $('nw-sres').innerHTML = `<p class="muted">${esc(t('nwLoadFail'))}</p>`; }
  }

  // ------------------------------------------------------------------ story actions
  story(id) {
    const all = [...((this.ed && this.ed.stories) || []), ...((this.breaking && this.breaking.items) || [])];
    return all.find((s) => s.id === id) || null;
  }
  edDateOf(id) { return this.ed && this.ed.stories.some((s) => s.id === id) ? this.ed.date : (this.status ? this.status.today : this.ed && this.ed.date); }
  markRead(id) { if (!this.data.read[id]) { this.data.read[id] = Math.floor(Date.now() / 1000); this.save(); } }
  async toggleMark(s) {
    if (this.data.marks[s.id]) delete this.data.marks[s.id];
    else this.data.marks[s.id] = { date: this.edDateOf(s.id), at: Math.floor(Date.now() / 1000), title: s.title, headline: (s.km && s.km.headline) || '', cat: s.cat, link: s.sources[0] ? s.sources[0].link : '', source: s.sources[0] ? s.sources[0].name : '' };
    await this.save(); this.render();
  }
  async toggleFollow(topic) {
    if (this.data.follow[topic]) delete this.data.follow[topic]; else this.data.follow[topic] = Math.floor(Date.now() / 1000);
    await this.save(); this.render();
  }
  async editNote(s) {
    const cur = this.data.notes[s.id];
    const r = await this.c.dialog({ title: t('nwNote'), html: `<p class="muted">${esc(N.headline(s, this.lang))}</p><textarea id="nw-note-t" rows="5" maxlength="5000" class="nw-note-t">${esc(cur ? cur.text : '')}</textarea>`, ok: t('save') });
    if (!r.ok) return;
    const v = ($('nw-note-t') ? $('nw-note-t').value : '').trim();
    if (v) this.data.notes[s.id] = { text: v, at: Math.floor(Date.now() / 1000), date: this.edDateOf(s.id) }; else delete this.data.notes[s.id];
    await this.save(); this.render();
  }
  _labels() {
    const k = ['published', 'eventDate', 'edition', 'facts', 'background', 'why', 'implications', 'cambodia', 'uncertainty', 'sources', 'noSummary', 'aiNote', 'notGiven', 'title', 'overview', 'diplomacy', 'economy', 'risks', 'watch'];
    const map = { published: 'nwPublished', eventDate: 'nwEventDate', edition: 'nwEdition', facts: 'nwPart_facts', background: 'nwPart_background', why: 'nwPart_why', implications: 'nwPart_implications', cambodia: 'nwPart_cambodia', uncertainty: 'nwPart_uncertainty', sources: 'nwSources', noSummary: 'nwNoSummary', aiNote: 'nwAiNote', notGiven: 'nwNotGiven', title: 'nwTitle', overview: 'nwOverview', diplomacy: 'nwOv_diplomacy', economy: 'nwOv_economy', risks: 'nwOv_risks', watch: 'nwOv_watch' };
    return Object.fromEntries(k.map((x) => [x, t(map[x])]));
  }
  _docxBlob(text, title) {
    return new Blob([docx(text, { font: 'Khmer OS Siemreap', size: 12, line: 1.5, margin: 2.2, align: 'left', centerTop: 2, indent: false, footer: 'ChandyDocument · ' + t('nwTitle'), pageNum: 'center' }, title)], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
  }
  async storyMenu(s) {
    const k = await this.c.actionSheet(N.headline(s, this.lang), [
      ['note', t('nwNote')], ['lib', t('nwSaveLib')], ['docx', t('nwWord')], ['print', t('nwPrint')], ['share', t('nwShare')],
    ]);
    if (!k) return;
    const text = N.storyText(s, this.edDateOf(s.id), this._labels(), this.lang, this.now);
    const title = N.headline(s, this.lang);
    if (k === 'note') return this.editNote(s);
    if (k === 'docx') return saveFile(this._docxBlob(text, title), fileName(title, 'docx'));
    if (k === 'lib') return this._toLibrary(text, title);
    if (k === 'print') return this.print(text);
    if (k === 'share') return this.share(title, text, s.sources[0] && s.sources[0].link);
  }
  async editionMenu() {
    if (!this.ed) return;
    const k = await this.c.actionSheet(t('nwTitle'), [['docx', t('nwWordEdition')], ['print', t('nwPrintEdition')], ['lib', t('nwSaveLibEdition')], ['prefs', t('nwPrefs')], ['usage', t('nwUsage')]]);
    if (!k) return;
    if (k === 'prefs') return this.prefs();
    if (k === 'usage') return this.usage();
    const text = N.editionText(this.ed, this._labels(), this.lang);
    const title = t('nwTitle') + ' ' + N.dateShort(this.ed.date, this.lang);
    if (k === 'docx') return saveFile(this._docxBlob(text, title), fileName(title, 'docx'));
    if (k === 'print') return this.print(text);
    if (k === 'lib') return this._toLibrary(text, title);
  }
  _toLibrary(text, title) {
    if (!this.c.importFiles) return;
    const blob = this._docxBlob(text, title);
    this.c.importFiles([new File([blob], fileName(title, 'docx'), { type: blob.type })]);
    this.c.toast(t('nwSavedLib'), 6000);
  }
  /** Printing / "Save as PDF": a clean A4 layout in Khmer fonts (title centred, sources with links). */
  print(text) {
    let el = $('print-area');
    if (!el) { el = document.createElement('div'); el.id = 'print-area'; document.body.appendChild(el); }
    el.style.cssText = "font-family:'Khmer OS Siemreap','Noto Sans Khmer',serif;font-size:12pt;line-height:1.75;padding:0";
    el.innerHTML = text.split('\n').map((line, i) => `<p style="margin:0 0 4pt;${i < 2 ? 'text-align:center;font-weight:700;font-size:14pt' : ''};overflow-wrap:anywhere">${esc(line) || '&nbsp;'}</p>`).join('');
    let st = $('print-style'); if (!st) { st = document.createElement('style'); st.id = 'print-style'; document.head.appendChild(st); }
    st.textContent = "@page{size:A4;margin:2cm;@bottom-center{content:counter(page);font-family:'Noto Sans Khmer',sans-serif;font-size:9pt}}";
    document.body.classList.add('printing-draft');
    const done = () => { document.body.classList.remove('printing-draft'); el.innerHTML = ''; window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    try { window.print(); } catch (_) { done(); }
  }
  async share(title, text, url) {
    try { if (navigator.share) { await navigator.share({ title, text: text.slice(0, 3000), url: url || undefined }); return; } } catch (e) { if (e && e.name === 'AbortError') return; }
    try { await navigator.clipboard.writeText(text); this.c.toast(t('nwCopied'), 4000); } catch (_) { this.c.toast(t('nwShareFail'), 5000); }
  }

  // ------------------------------------------------------------------ Ask AI about a story
  async ask(s) {
    if (!this.c.online()) { this.c.toast(t('kNeedNet'), 6000); return; }
    if (this.status && !this.status.ai) { this.c.toast(t('nwAskOff'), 7000); return; }
    const presets = ['why', 'background', 'consequences', 'cambodia', 'compare', 'brief'];
    const r = await this.c.dialog({ title: t('nwAsk'), ok: t('nwAskSend'), html: `<p class="muted">${esc(N.headline(s, this.lang))}</p>
      <div class="nw-presets">${presets.map((p) => `<button type="button" class="nw-chip" data-preset="${p}">${esc(t('nwQ_' + p))}</button>`).join('')}</div>
      <textarea id="nw-ask-q" rows="3" maxlength="2000" class="nw-note-t" placeholder="${esc(t('nwAskPh'))}"></textarea>
      <p class="muted nw-ask-note">${esc(t('nwAskNote'))}</p>` });
    if (!r.ok) return;
    const q = ($('nw-ask-q') ? $('nw-ask-q').value : '').trim();
    if (!q) return;
    this.open1.add(s.id);
    const log = this.asks.get(s.id) || [];
    const pending = { q, a: '…', refs: [], unc: '' };
    log.push(pending); this.asks.set(s.id, log); this.render(); this._scrollTo(s.id, '.nw-asklog');
    try {
      const res = await this.c.postJson('api/news.php', { action: 'ask', date: this.edDateOf(s.id), id: s.id, q, history: log.slice(0, -1).slice(-4).map((x) => ({ q: x.q, a: x.a })) });
      Object.assign(pending, { a: res.answer, refs: res.refs || [], unc: res.uncertainty || '' });
    } catch (e) {
      log.pop();
      const code = (e && e.code) || 'api_error';
      this.c.toast(code === 'news_ai_off' ? t('nwAskOff') : code.includes('budget') ? t('nwBudget') : (this.c.errText ? this.c.errText(code) : code), 7000);
    }
    this.render(); this._scrollTo(s.id, '.nw-asklog');
  }
  _scrollTo(id, sel) { const c = $('nw-s-' + id); const el = c && (sel ? c.querySelector(sel) : c); if (el) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }

  // ------------------------------------------------------------------ read aloud (whole briefing or one story)
  playBriefing() {
    if (!this.ed) return;
    const q = N.briefingQueue(this.ed, this.data.prefs.mode, N.filterStories(this.ed.stories, this.f, this.data.follow));
    if (!this.ed.overview && !q.length) { this.c.toast(t('nwNothingToRead'), 5000); return; }
    this._play(q.length ? q : this.ed.stories.map((s) => ({ id: s.id, text: s.title })), 0);
  }
  playStory(s) {
    if (this.audio && this.audio.queue.length === 1 && this.audio.queue[0].id === s.id) { this.stopAudio(); return; }
    this._play([{ id: s.id, text: N.speechOf(s, this.data.prefs.mode) }], 0);
    this.markRead(s.id);
  }
  _play(queue, i) {
    SP.stop();
    if (i < 0 || i >= queue.length) { this.stopAudio(); return; }
    this.audio = { queue, i, paused: false };
    const item = queue[i];
    const res = SP.speak(item.text, { id: 'news:' + item.id + ':' + i, rate: this.data.prefs.rate, onState: (st) => {
      if (!this.audio || this.audio.queue !== queue) return;
      if (st === 'done') this._play(queue, i + 1);
      else if (st === 'error') { this.c.toast(t('nwSpeakErr'), 5000); this.stopAudio(); }
      this._audioBar();
    } });
    if (res === 'no-voice') { this.c.toast(t('speakNoVoice'), 9000); this.stopAudio(); return; }
    if (res === 'unsupported') { this.c.toast(t('nwSpeakUnsupported'), 6000); this.stopAudio(); return; }
    if (item.id !== 'overview') this.markRead(item.id);
    this._audioBar();
  }
  stopAudio() { this.audio = null; SP.stop(); this._audioBar(); }
  _audioBar() {
    const bar = $('nw-audio'); if (!bar) return;
    bar.hidden = !this.audio;
    if (!this.audio) return;
    const a = this.audio, item = a.queue[a.i];
    const s = item.id === 'overview' ? null : this.story(item.id);
    $('nw-a-info').textContent = `${num(a.i + 1)}/${num(a.queue.length)} · ${item.id === 'overview' ? t('nwOverview') : (s ? N.headline(s, this.lang) : '')}`;
    $('nw-a-pause').textContent = a.paused ? t('nwResume') : t('nwPause');
    $('nw-a-rate').value = String(this.data.prefs.rate);
  }

  // ------------------------------------------------------------------ preferences and usage
  async prefs() {
    const p = this.data.prefs, st = this.status || {}, s = st.settings || {};
    const r = await this.c.dialog({ title: t('nwPrefs'), ok: t('save'), html: `<div class="nw-prefs">
      <h4>${esc(t('nwPrefsMine'))}</h4><p class="muted">${esc(t('nwPrefsMineNote'))}</p>
      <label>${esc(t('nwPrefMode'))} <select id="np-mode"><option value="quick"${p.mode === 'quick' ? ' selected' : ''}>${esc(t('nwQuick'))}</option><option value="detail"${p.mode === 'detail' ? ' selected' : ''}>${esc(t('nwDetail'))}</option></select></label>
      <label>${esc(t('nwPrefLang'))} <select id="np-lang"><option value="km"${p.lang === 'km' ? ' selected' : ''}>ខ្មែរ</option><option value="en"${p.lang === 'en' ? ' selected' : ''}>English (${esc(t('nwPrefLangEn'))})</option></select></label>
      <label>${esc(t('nwSpeed'))} <select id="np-rate">${[0.75, 0.85, 0.95, 1.1, 1.25, 1.4].map((x) => `<option value="${x}"${Math.abs(p.rate - x) < 0.01 ? ' selected' : ''}>${x}×</option>`).join('')}</select></label>
      <label class="k-check"><input type="checkbox" id="np-alerts"${p.alerts ? ' checked' : ''}> ${esc(t('nwPrefAlerts'))}</label><p class="muted">${esc(t('nwPrefAlertsNote'))}</p>
      <fieldset><legend>${esc(t('nwPrefCatsShown'))}</legend>${N.CATS.filter((c) => c !== 'top').map((c) => `<label class="k-check"><input type="checkbox" data-pcat="${c}"${p.cats.includes(c) ? '' : ' checked'}> ${esc(t('nwCat_' + c))}</label>`).join('')}</fieldset>
      <h4>${esc(t('nwPrefsServer'))}</h4><p class="muted">${esc(t('nwPrefsServerNote'))}</p>
      <label>${esc(t('nwPrefTime'))} <input type="time" id="ns-time" min="03:00" max="09:59" value="${esc(s.collect_time || '05:00')}"></label>
      <label>${esc(t('nwPrefCount'))} <input type="number" id="ns-count" min="5" max="20" value="${esc(s.story_count || 15)}"></label>
      <label>${esc(t('nwPrefExtra'))} <input type="number" id="ns-extra" min="0" max="30" value="${esc(s.extra_count != null ? s.extra_count : 12)}"></label>
      <label>${esc(t('nwPrefFocus'))} <input type="text" id="ns-focus" value="${esc((s.focus_countries || []).join(', '))}" placeholder="Cambodia, Thailand, Vietnam"></label>
      <fieldset><legend>${esc(t('nwPrefCatsCollected'))}</legend>${N.CATS.filter((c) => c !== 'top').map((c) => `<label class="k-check"><input type="checkbox" data-scat="${c}"${(s.categories_off || []).includes(c) ? '' : ' checked'}> ${esc(t('nwCat_' + c))}</label>`).join('')}</fieldset>
      <fieldset><legend>${esc(t('nwPrefSources'))}</legend>${(st.health || []).map((h) => `<label class="k-check"><input type="checkbox" data-src="${esc(h.id)}"${(s.sources_off || []).includes(h.id) ? '' : ' checked'}> ${esc(h.name)} <span class="muted">${h.ok === null ? '' : h.ok ? '✓' : '⚠ ' + esc(t('nwSrcFail'))}${h.headline_only ? ' · ' + esc(t('nwHeadlineOnly')) : ''}</span></label>`).join('')}${(s.sources_off || []).filter((id) => !(st.health || []).some((h) => h.id === id)).map((id) => { const a = (st.all_sources || []).find((x) => x.id === id); return `<label class="k-check"><input type="checkbox" data-src="${esc(id)}"> ${esc(a ? a.name : id)}</label>`; }).join('')}</fieldset>
      <label class="k-check"><input type="checkbox" id="ns-breaking"${s.breaking !== false ? ' checked' : ''}> ${esc(t('nwPrefBreaking'))}</label>${st.breaking ? '' : `<p class="muted">${esc(t('nwBreakingConfigOff'))}</p>`}
      <label>${esc(t('nwPrefRetention'))} <select id="ns-ret">${[90, 180, 365, 730, 1095].map((d) => `<option value="${d}"${+s.retention_days === d ? ' selected' : ''}>${num(d)} ${esc(t('nwDays'))}</option>`).join('')}</select></label>
      <label>${esc(t('nwPrefBudget'))} <input type="number" id="ns-budget" min="0" step="0.1" max="${esc(s.config_daily_budget || 1.5)}" value="${esc(s.daily_budget)}"> <span class="muted">USD · ${esc(t('nwPrefBudgetMax', { n: s.config_daily_budget }))}</span></label>
    </div>` });
    if (!r.ok) return;
    const v = (id) => ($(id) ? $(id).value : '');
    this.data.prefs = { ...p, mode: v('np-mode'), lang: v('np-lang'), rate: +v('np-rate') || 0.95, alerts: !!($('np-alerts') && $('np-alerts').checked),
      cats: [...document.querySelectorAll('[data-pcat]')].filter((x) => !x.checked).map((x) => x.dataset.pcat) };
    if (this.data.prefs.alerts && 'Notification' in window && Notification.permission === 'default') { try { await Notification.requestPermission(); } catch (_) { /* refused */ } }
    await this.save();
    const settings = {
      collect_time: v('ns-time'), story_count: +v('ns-count'), extra_count: +v('ns-extra'),
      focus_countries: v('ns-focus').split(',').map((x) => x.trim()).filter(Boolean),
      categories_off: [...document.querySelectorAll('[data-scat]')].filter((x) => !x.checked).map((x) => x.dataset.scat),
      sources_off: [...document.querySelectorAll('[data-src]')].filter((x) => !x.checked).map((x) => x.dataset.src),
      breaking: !!($('ns-breaking') && $('ns-breaking').checked), retention_days: +v('ns-ret'),
      daily_budget: v('ns-budget') === '' ? null : +v('ns-budget'),
    };
    try { const res = await this.c.postJson('api/news.php', { action: 'settings', settings }); this.status = res.status; this.c.toast(t('nwPrefsSaved'), 4000); } catch (_) { this.c.toast(t('nwPrefsFail'), 6000); }
    this.render();
  }
  async usage() {
    let est = null;
    try { est = (await this.c.postJson('api/news.php', { action: 'estimate' })).estimate; } catch (_) { /* offline */ }
    const st = this.status || {}, u = st.usage || {};
    const usd = (x) => '$' + (+x || 0).toFixed(x < 1 ? 3 : 2);
    const hist = (u.history || []).slice(-30);
    await this.c.dialog({ title: t('nwUsage'), cancel: '', html: `<div class="nw-usage">
      <p>${esc(st.ai ? t('nwAiOn') : t('nwAiOffLong'))}</p>
      <table class="nw-tbl"><tr><th></th><th>${esc(t('nwUsageSpent'))}</th><th>${esc(t('nwUsageCap'))}</th><th>${esc(t('nwUsageCalls'))}</th></tr>
        <tr><td>${esc(t('nwToday'))}</td><td>${usd(u.day)}</td><td>${usd(u.day_cap)}</td><td>${num(u.calls_day || 0)}</td></tr>
        <tr><td>${esc(t('nwMonth'))}</td><td>${usd(u.month)}</td><td>${usd(u.month_cap)}</td><td>${num(u.calls_month || 0)}</td></tr></table>
      ${hist.length ? `<p class="muted">${esc(t('nwUsageHistory'))}: ${hist.map((h) => `${esc(h.d.slice(5))} ${usd(h.usd)}`).join(' · ')}</p>` : ''}
      ${est ? `<h4>${esc(t('nwEstimate'))}</h4><p>${esc(t('nwEstimateLine', { d: usd(est.day), m: usd(est.month), n: num(est.stories) }))}</p>
        <table class="nw-tbl"><tr><th>${esc(t('nwTier'))}</th><th>${esc(t('nwPerDay'))}</th><th>${esc(t('nwPerMonth'))}</th></tr>${Object.entries(est.tiers).map(([k, x]) => `<tr><td>${esc(t('nwTier_' + k))}</td><td>${usd(x.day)}</td><td>${usd(x.month)}</td></tr>`).join('')}</table>
        <p class="muted">${esc(t('nwEstimateNote'))}</p>` : ''}
      <p class="muted">${esc(t('nwModels'))}: ${esc(Object.values(st.models || {}).join(' · '))}</p></div>` });
  }

  // ------------------------------------------------------------------ breaking-news alerts (while the app is open)
  _startPoll() {
    if (this._poll) return;
    this._poll = setInterval(() => {
      if (document.hidden || !this.c.online()) return;
      if (!this.isOpen && !this.data.prefs.alerts && !$('home-news')) return;
      this.refresh(false);
    }, POLL_MS);
  }
  _notifyBreaking() {
    const items = (this.breaking && this.breaking.items) || [];
    const fresh = items.filter((s) => s.state === 'new' && !this.seenBreaking.has(s.id));
    const first = this.seenBreaking.size === 0 && !this._primed;
    for (const s of items) this.seenBreaking.add(s.id);
    this._primed = true;
    if (first || !fresh.length || !this.data.prefs.alerts) return;           // never alert for what was already there at start
    const s = fresh[0];
    this.c.toast(t('nwBreakingToast', { h: N.headline(s, this.lang) }), 9000);
    try { if ('Notification' in window && Notification.permission === 'granted' && document.hidden) new Notification(t('nwBreaking'), { body: N.headline(s, this.lang), tag: 'news-' + s.id }); } catch (_) { /* not supported */ }
  }

  // ------------------------------------------------------------------ home screen card
  /** Today's briefing on the home screen: date, lead and the first headlines (from the copy already loaded). */
  async renderHome(el) {
    if (!el) return;
    if (!this.ed && Date.now() - (this._homeTry || 0) > 60000) { this._homeTry = Date.now(); await this.loadData(); await this.refresh(false); this._startPoll(); return; }
    const e = this.ed;
    if (!e || (this.status && this.status.enabled === false && !e)) { el.hidden = true; return; }
    const L = this.lang, fr = N.freshness(e, this.status, this.now);
    const lead = e.overview && e.stories.find((s) => s.id === e.overview.lead_id);
    const top = e.stories.filter((s) => s !== lead).slice(0, 3);
    const brN = ((this.breaking && this.breaking.items) || []).filter((s) => s.state !== 'previous').length;
    el.hidden = false;
    el.innerHTML = `<h3><span>${esc(t('nwTitle'))}</span><button type="button" class="link-btn" data-news-open="1">${esc(t('nwOpen'))} ›</button></h3>
      <p class="hn-date">${esc(N.dateLong(e.date, L))} <span class="nw-fresh ${fr.kind === 'today' ? 'ok' : 'old'}">${esc(fr.kind === 'today' ? t('nwFreshToday') : t('nwFreshOld'))}</span>${brN ? ` <span class="nw-blabel new">${esc(t('nwBreakingN', { n: num(brN) }))}</span>` : ''}</p>
      ${lead && lead.image && /^[a-f0-9]{40}$/.test(lead.image.id || '') ? `<button type="button" class="hn-photo" data-news-story="${esc(lead.id)}" aria-label="${esc(N.headline(lead, L))}"><img src="${esc(this.imgSrc(lead.image.id, 't'))}" alt="" loading="lazy" decoding="async"></button><p class="hn-credit muted">${esc(t('nwPhotoCredit', { s: lead.image.credit || '' }))}</p>` : ''}
      ${lead ? `<p class="hn-lead"><b>${esc(N.headline(lead, L))}</b></p>${e.overview.lead ? `<p class="hn-lead-t">${esc(e.overview.lead)}</p>` : ''}` : ''}
      <ul class="hn-list">${top.map((s) => `<li><button type="button" class="link-btn" data-news-story="${esc(s.id)}">${esc(N.headline(s, L))}</button></li>`).join('')}</ul>`;
    const ph = el.querySelector('.hn-photo img');
    if (ph) ph.addEventListener('error', () => { const b = ph.closest('.hn-photo'); if (b) { b.nextElementSibling?.remove(); b.remove(); } }, { once: true });
  }

  // ------------------------------------------------------------------ events
  _bind() {
    const root = $('nview'); if (!root) return;
    root.addEventListener('click', (ev) => {
      const b = ev.target.closest('button, a.nw-ref'); if (!b) return;
      if (b.id === 'nw-refresh') return this.refresh(true);
      if (b.id === 'nw-play') return this.playBriefing();
      if (b.id === 'nw-archive') { this.view = 'archive'; return this.render(); }
      if (b.id === 'nw-back') { this.view = 'today'; this.refresh(false); return this.render(); }
      if (b.id === 'nw-sback') { const back = this._backTo; this.view = 'today'; this.cur = null; this.render(); if (back) this._scrollTo(back); return; }
      if (b.dataset.story) return this.openStory(b.dataset.story);
      if (b.id === 'nw-menu') return this.editionMenu();
      if (b.id === 'nw-a-stop') return this.stopAudio();
      if (b.id === 'nw-a-next' && this.audio) return this._play(this.audio.queue, this.audio.i + 1);
      if (b.id === 'nw-a-prev' && this.audio) return this._play(this.audio.queue, Math.max(0, this.audio.i - 1));
      if (b.id === 'nw-a-pause' && this.audio) { if (this.audio.paused) { SP.resume(); this.audio.paused = false; } else { SP.pause(); this.audio.paused = true; } return this._audioBar(); }
      if (b.dataset.mode) { this.data.prefs.mode = b.dataset.mode; this.open1.clear(); this.save(); return this.render(); }
      if (b.dataset.cat) { this.f.cat = b.dataset.cat; return this.render(); }
      if (b.dataset.goto && this.view === 'story') return this.openStory(b.dataset.goto);
      if (b.dataset.goto) { const id = b.dataset.goto; this.open1.add(id); this.f.cat = 'all'; this.f.q = ''; this.render(); return this._scrollTo(id); }
      if (b.dataset.topic) return this.toggleFollow(b.dataset.topic);
      if (b.dataset.tsearch) { $('nw-sq').value = b.dataset.tsearch; return this._search(b.dataset.tsearch); }
      if (b.dataset.unmark) { delete this.data.marks[b.dataset.unmark]; this.save(); return this.render(); }
      if (b.dataset.open) { const sid = b.dataset.sid; return this.loadEdition(b.dataset.open).then(() => { if (sid) { this.open1.add(sid); this.render(); this._scrollTo(sid); } }); }
      if (b.classList.contains('nw-ref')) return;   // in-page link to the numbered source
      const card = b.closest('[data-id]'); if (!card) return;
      const s = this.story(card.dataset.id); if (!s) return;
      const act = b.dataset.act;
      if (act === 'toggle') { if (this.open1.has(s.id)) this.open1.delete(s.id); else { this.open1.add(s.id); this.markRead(s.id); } return this.render(); }
      if (act === 'speak') return this.playStory(s);
      if (act === 'ask') return this.ask(s);
      if (act === 'mark') return this.toggleMark(s);
      if (act === 'menu') return this.storyMenu(s);
    });
    // a picture that cannot be loaded (offline, removed from the cache) becomes the labelled illustration
    root.addEventListener('error', (ev) => {
      const img = ev.target;
      if (!img || img.tagName !== 'IMG' || !img.classList.contains('nw-photo')) return;
      const th = img.closest('.nw-thumb');
      if (th) { th.outerHTML = this._thumb('', img.dataset.cat); return; }
      const fig = img.closest('.nw-fig'); if (!fig) return;
      const variant = ['feature', 'large', 'small', 'article'].find((v) => fig.classList.contains(v)) || 'large';
      if (variant === 'small') { fig.remove(); return; }
      fig.outerHTML = this._illus(img.dataset.cat || 'top', variant);
    }, true);
    root.addEventListener('input', (ev) => {
      if (ev.target.id === 'nw-q') { this.f.q = ev.target.value; clearTimeout(this._qt); this._qt = setTimeout(() => { const pos = ev.target.selectionStart; this.render(); const q = $('nw-q'); if (q) { q.focus(); try { q.setSelectionRange(pos, pos); } catch (_) { /* fine */ } } }, 250); }
    });
    root.addEventListener('change', (ev) => {
      if (ev.target.id === 'nw-followed') { this.f.followed = ev.target.checked; this.render(); }
      if (ev.target.id === 'nw-a-rate') { this.data.prefs.rate = +ev.target.value || 0.95; this.save(); if (this.audio) this._play(this.audio.queue, this.audio.i); }
    });
    root.addEventListener('submit', (ev) => {
      if (ev.target.id !== 'nw-search') return;
      ev.preventDefault();
      this._search($('nw-sq').value.trim(), { cat: $('nw-scat').value, country: $('nw-scountry').value.trim(), from: $('nw-sfrom').value, to: $('nw-sto').value });
    });
    // a preset question fills the box in the Ask dialog (the dialog lives outside the view)
    document.addEventListener('click', (ev) => { const p = ev.target.closest && ev.target.closest('[data-preset]'); if (p && $('nw-ask-q')) { $('nw-ask-q').value = t('nwQ_' + p.dataset.preset + '_q'); $('nw-ask-q').focus(); } });
  }
}
