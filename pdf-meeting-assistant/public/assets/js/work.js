// v2.4 project workspaces and tasks (ការងារ): one screen with two tabs.
//  - A project gathers documents, calendar meetings, tasks, milestones, decisions, open questions and notes.
//    Documents are only LINKED to a project (their file, folder and labels are not changed; one document may be in
//    several projects). Removing a document from a project never deletes it.
//  - Everything is kept in the encrypted library (vault entry 'work') and synced like the calendar.
//  - A project can carry its own AI rule (normal / ask first / never): the stricter of the project's rule and the
//    document's own label applies to every AI request that carries the document.
import { t, num } from './i18n.js';
import * as W from './workcore.js';
import * as DI from './docintel.js';
import * as B from './briefcore.js';
import { verifyQuote } from './klib.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtDay = (d) => { if (!d) return ''; try { return new Date(d + 'T12:00:00').toLocaleDateString(document.documentElement.lang === 'en' ? 'en-GB' : 'km-KH', { day: 'numeric', month: 'short', year: 'numeric' }); } catch (_) { return d; } };

export class Work {
  /** c: {library, dialog, toast, actionSheet, openDoc(id), saved(), askProject(project, mode), events(): calendar events, openEvent(id, date)} */
  constructor(c) {
    this.c = c;
    this.w = W.normWork(null);
    this.loaded = false; this.failed = false;
    this.tab = 'today'; this.pid = null; this.showDone = false; this.part = '';
    this._bind();
  }
  get isOpen() { return !!$('wview') && !$('wview').hidden; }
  get projects() { return this.w.projects; }
  get tasks() { return this.w.tasks; }
  project(id) { return this.w.projects.find((p) => p.id === id) || null; }
  projectsOf(docId) { return this.w.projects.filter((p) => p.docs.includes(docId)); }

  // ------------------------------------------------------------------ storage
  async load() {
    const lib = this.c.library;
    if (!lib.active) { this.w = W.normWork(null); this.loaded = false; return; }
    try { this.w = W.normWork(await lib.vault.kvGet('work')); this.loaded = true; this.failed = false; }
    catch (_) { this.w = W.normWork(null); this.loaded = false; this.failed = true; }     // unreadable: never overwritten
  }
  /** A newer copy arrived from another device. */
  setData(v) { this.w = W.normWork(v); this.loaded = true; this.failed = false; if (this.isOpen) this.render(); if (this.onChange) this.onChange(); }
  drop() { this.w = W.normWork(null); this.loaded = false; this.pid = null; if (this.isOpen) this.close(); }
  async save() {
    if (!this.loaded || this.failed || !this.c.library.active) return false;
    // one write at a time, always of the newest state (two quick changes can never be stored out of order)
    const run = async () => {
      try { await this.c.library.vault.kvSet('work', { ...this.w, at: Date.now() }); if (this.c.saved) this.c.saved(); return true; }
      catch (_) { this.c.toast(t('saveFailStorage'), 7000); return false; }
    };
    this._q = (this._q || Promise.resolve()).then(run, run);
    if (this.onChange) this.onChange();
    return this._q;
  }
  get busy() { return this.isOpen && !!document.querySelector('#dialog:not([hidden]) .w-form'); }

  // ------------------------------------------------------------------ changes (used by the screen and by other parts of the app)
  async saveProject(p) {
    const now = Date.now(), i = this.w.projects.findIndex((x) => x.id === p.id);
    const n = W.normProject({ ...p, updatedAt: now }, now);
    if (i >= 0) this.w.projects[i] = n; else this.w.projects.push(n);
    await this.save(); return n;
  }
  async saveTask(k) {
    const now = Date.now(), i = this.w.tasks.findIndex((x) => x.id === k.id);
    const n = W.normTask({ ...k, updatedAt: now }, now);
    if (i >= 0) this.w.tasks[i] = n; else this.w.tasks.push(n);
    await this.save(); return n;
  }
  async toggleTask(id) {
    const i = this.w.tasks.findIndex((x) => x.id === id); if (i < 0) return;
    const k = this.w.tasks[i];
    if (k.done) this.w.tasks[i] = { ...k, done: false, doneAt: 0, updatedAt: Date.now() };
    else { const [done, next] = W.completeTask(k); this.w.tasks[i] = done; if (next) { this.w.tasks.push(next); this.c.toast(t('wRepeatNext', { d: fmtDay(next.due) })); } }
    await this.save();
  }
  async addDocs(pid, ids) {
    const p = this.project(pid); if (!p) return;
    await this.saveProject({ ...p, docs: [...new Set([...p.docs, ...ids])] });
  }

  // ------------------------------------------------------------------ screen
  async open(o = {}) {
    $('wview').hidden = false;
    document.getElementById('app').classList.add('view-work');
    if (!this.loaded) await this.load();
    if (o.tab) this.tab = o.tab;
    if ('project' in o) { this.pid = o.project; this.tab = 'projects'; }
    this.render();
  }
  close() { if ($('wview')) $('wview').hidden = true; document.getElementById('app')?.classList.remove('view-work'); }

  _docs() { return this.c.library.all || []; }
  _doc(id) { return this._docs().find((d) => d.id === id); }
  render() {
    const root = $('wview'); if (!root) return;
    const head = `<header class="k-head"><h2 id="w-title">${esc(t('wTitle'))}</h2>
      <div class="seg w-tabs" role="tablist">${['today', 'projects', 'tasks', ...(this.c.openWriter ? ['write'] : [])].map((k) => `<button type="button" role="tab" data-wtab="${k}" aria-selected="${this.tab === k}"${this.tab === k ? ' class="on"' : ''}>${esc(t('wTab_' + k))}${k === 'tasks' ? this._badge() : ''}</button>`).join('')}</div></header>`;
    let body;
    if (this.failed) body = `<p class="k-warn">${esc(t('wLoadFailed'))}</p>`;
    else if (this.tab === 'tasks') body = this._tasksHtml();
    else if (this.tab === 'today') body = this._todayHtml();
    else if (this.pid && this.project(this.pid)) body = this._projectHtml(this.project(this.pid));
    else { this.pid = null; body = this._listHtml(); }
    root.innerHTML = head + `<div class="k-main w-main">${body}</div>`;
  }
  _badge() { const b = W.taskBuckets(this.tasks); const n = b.overdue.length + b.today.length; return n ? ` <span class="w-count">${num(n)}</span>` : ''; }

  _listHtml() {
    const ps = [...this.projects].sort((a, b) => (a.status === 'done') - (b.status === 'done') || b.updatedAt - a.updatedAt);
    return `<div class="w-bar"><button type="button" class="btn-primary" id="w-new">＋ ${esc(t('wNewProject'))}</button></div>
      ${ps.length ? `<ul class="w-cards">${ps.map((p) => {
        const s = W.projectStats(p, this.tasks, this._docs());
        return `<li><button type="button" class="w-card" data-open="${esc(p.id)}"><b>${esc(p.name)}</b>
          <span class="w-meta"><span class="lib-badge w-st-${p.status}">${esc(t('wSt_' + p.status))}</span>${p.ai !== 'normal' ? ` <span class="lib-badge cl-${p.ai === 'never' ? 'restricted' : 'confidential'}">${esc(t('wAi_' + p.ai))}</span>` : ''}</span>
          <span class="w-nums">${esc(t('wNDocs', { n: num(s.docs) }))} · ${esc(t('wNTasks', { n: num(s.tasksOpen) }))}${s.overdue ? ` · <span class="w-late">${esc(t('wNOverdue', { n: num(s.overdue) }))}</span>` : ''}</span>
          ${s.next ? `<span class="w-next">${esc(t('wNext'))} ${esc(fmtDay(s.next.date))} — ${esc(s.next.title)}</span>` : ''}</button></li>`;
      }).join('')}</ul>` : `<p class="muted w-empty">${esc(t('wNoProjects'))}</p>`}`;
  }

  _projectHtml(p) {
    const s = W.projectStats(p, this.tasks, this._docs());
    const docs = p.docs.map((id) => this._doc(id)).filter((d) => d && !d.binnedAt);
    const tasks = this.tasks.filter((k) => k.project === p.id);
    const open = W.taskBuckets(tasks);
    const evs = new Map((this.c.events ? this.c.events() : []).map((e) => [e.id, e]));
    const tl = W.projectTimeline(p, { docs: this._docs(), tasks, events: [...evs.values()] });
    const row = (cls, inner) => `<li class="w-row ${cls}">${inner}</li>`;
    const addForm = (kind, ph, withDate) => `<form class="w-add" data-add="${kind}"><input type="text" name="text" maxlength="300" placeholder="${esc(ph)}" aria-label="${esc(ph)}">${withDate ? `<input type="date" name="date" aria-label="${esc(t('wDate'))}">` : ''}<button type="submit" class="btn-secondary">${esc(t('wAdd'))}</button></form>`;
    return `<div class="w-bar"><button type="button" class="link-btn" id="w-back">‹ ${esc(t('wAllProjects'))}</button>
        <span class="w-grow"></span><button type="button" class="btn-secondary" id="w-edit">${esc(t('wEdit'))}</button></div>
      <section class="w-sec w-dash" id="w-dash"><h3>${esc(p.name)} <span class="lib-badge w-st-${p.status}">${esc(t('wSt_' + p.status))}</span>${p.ai !== 'normal' ? ` <span class="lib-badge cl-${p.ai === 'never' ? 'restricted' : 'confidential'}">${esc(t('wAi_' + p.ai))}</span>` : ''}</h3>
        ${p.desc ? `<p class="w-desc">${esc(p.desc)}</p>` : ''}
        <div class="w-stats">
          <div><b>${num(s.docs)}</b><span>${esc(t('wStatDocs'))}</span></div>
          <div><b>${num(s.tasksOpen)}</b><span>${esc(t('wStatOpen'))}</span></div>
          <div${s.overdue ? ' class="w-late"' : ''}><b>${num(s.overdue)}</b><span>${esc(t('wStatOverdue'))}</span></div>
          <div><b>${num(s.milestonesDone)}/${num(s.milestones)}</b><span>${esc(t('wStatMilestones'))}</span></div>
          <div><b>${num(s.issuesOpen)}</b><span>${esc(t('wStatIssues'))}</span></div>
          <div><b>${num(s.decisions)}</b><span>${esc(t('wStatDecisions'))}</span></div>
        </div>
        ${s.next ? `<p class="w-next">${esc(t('wNext'))} <b>${esc(fmtDay(s.next.date))}</b> — ${esc(s.next.title)}</p>` : ''}
        <div class="k-row">${p.ai === 'never' ? `<span class="muted">${esc(t('wAiNeverNote'))}</span>` : `<button type="button" class="btn-primary" id="w-ask"><svg><use href="#i-chat"/></svg><span>${esc(t('wAsk'))}</span></button>
          <button type="button" class="btn-secondary" id="w-sum"><span>${esc(t('wSummary'))}</span></button>`}</div>
      </section>
      <section class="w-sec"><h3>${esc(t('wDocs'))} (${num(docs.length)})</h3>
        ${s.missingDocs ? `<p class="muted">${esc(t('wMissingDocs', { n: num(s.missingDocs) }))}</p>` : ''}
        <ul class="w-list" id="w-docs">${docs.map((d) => row('', `<button type="button" class="link-btn w-doc" data-doc="${esc(d.id)}">${esc(d.title || d.name || '?')}</button><small class="muted">${esc([d.docDate || '', d.category ? t('cat_' + d.category) : ''].filter(Boolean).join(' · '))}</small><button type="button" class="w-x" data-rm="docs" data-id="${esc(d.id)}" aria-label="${esc(t('wRemoveDoc'))}">×</button>`)).join('')}</ul>
        <div class="k-row"><button type="button" class="btn-secondary" id="w-adddocs">＋ ${esc(t('wAddDocs'))}</button>${docs.length ? `<button type="button" class="btn-secondary" id="w-related">${esc(t('wRelated'))}</button>` : ''}</div>
      </section>
      <section class="w-sec"><h3>${esc(t('wTasks'))}</h3>
        <ul class="w-list" id="w-ptasks">${[...open.overdue, ...open.today, ...open.week, ...open.later, ...open.noDate, ...open.done.slice(0, 5)].map((k) => this._taskRow(k)).join('')}</ul>
        ${addForm('task', t('wTaskPh'), true)}
      </section>
      <section class="w-sec"><h3>${esc(t('wMilestones'))}</h3>
        <ul class="w-list" id="w-miles">${p.milestones.map((m) => row(m.done ? 'done' : '', `<label class="w-tick"><input type="checkbox" data-tick="milestones" data-id="${esc(m.id)}"${m.done ? ' checked' : ''}><span>${esc(m.title)}</span></label><small class="muted">${esc(fmtDay(m.date))}</small><button type="button" class="w-x" data-rm="milestones" data-id="${esc(m.id)}" aria-label="${esc(t('wDelete'))}">×</button>`)).join('')}</ul>
        ${addForm('milestones', t('wMilestonePh'), true)}
      </section>
      <section class="w-sec"><h3>${esc(t('wEvents'))}</h3>
        <ul class="w-list" id="w-events">${p.events.map((id) => evs.get(id)).filter(Boolean).map((e) => row('', `<button type="button" class="link-btn" data-ev="${esc(e.id)}" data-date="${esc(e.date || '')}">${esc(e.title || '?')}</button><small class="muted">${esc(fmtDay(e.date))}${e.start ? ' ' + esc(e.start) : ''}</small><button type="button" class="w-x" data-rm="events" data-id="${esc(e.id)}" aria-label="${esc(t('wDelete'))}">×</button>`)).join('')}</ul>
        <div class="k-row"><button type="button" class="btn-secondary" id="w-addev">＋ ${esc(t('wAddEvent'))}</button></div>
      </section>
      <section class="w-sec"><h3>${esc(t('wDecisions'))}</h3>
        <ul class="w-list" id="w-decs">${p.decisions.map((m) => row('', `<span>${esc(m.text)}</span><small class="muted">${esc(fmtDay(m.date))}</small><button type="button" class="w-x" data-rm="decisions" data-id="${esc(m.id)}" aria-label="${esc(t('wDelete'))}">×</button>`)).join('')}</ul>
        ${addForm('decisions', t('wDecisionPh'), true)}
      </section>
      <section class="w-sec"><h3>${esc(t('wIssues'))}</h3>
        <ul class="w-list" id="w-issues">${p.issues.map((m) => row(m.done ? 'done' : '', `<label class="w-tick"><input type="checkbox" data-tick="issues" data-id="${esc(m.id)}"${m.done ? ' checked' : ''}><span>${esc(m.text)}</span></label><button type="button" class="w-x" data-rm="issues" data-id="${esc(m.id)}" aria-label="${esc(t('wDelete'))}">×</button>`)).join('')}</ul>
        ${addForm('issues', t('wIssuePh'), false)}
      </section>
      <section class="w-sec"><h3>${esc(t('wNotes'))}</h3>
        <textarea id="w-notes" rows="5" maxlength="20000" placeholder="${esc(t('wNotesPh'))}">${esc(p.notes)}</textarea><p class="muted w-saved" id="w-notes-state"></p>
      </section>
      <section class="w-sec"><h3>${esc(t('wTimeline'))}</h3>
        ${tl.length ? `<ol class="w-tl" id="w-tl">${tl.map((e) => `<li class="w-tl-${e.kind}${e.done ? ' done' : ''}"><time>${esc(fmtDay(e.date))}</time><span class="k-kind">${esc(t('wTl_' + e.kind))}</span> ${e.kind === 'doc' || e.kind === 'added' ? `<button type="button" class="link-btn w-doc" data-doc="${esc(e.id)}">${esc(e.title)}</button>` : esc(e.title)}</li>`).join('')}</ol>` : `<p class="muted">${esc(t('wTimelineEmpty'))}</p>`}
      </section>`;
  }

  _taskRow(k, withProject = false) {
    const p = withProject && k.project ? this.project(k.project) : null;
    const late = !k.done && k.due && k.due < W.ymd();
    const subDone = k.sub.filter((s) => s.done).length;
    return `<li class="w-row w-task${k.done ? ' done' : ''}${late ? ' late' : ''} w-p${k.prio}" data-task="${esc(k.id)}">
      <label class="w-tick"><input type="checkbox" data-tick="task" data-id="${esc(k.id)}"${k.done ? ' checked' : ''} aria-label="${esc(t('wDone'))}"><span></span></label>
      <button type="button" class="w-tbody" data-edit="${esc(k.id)}"><span class="w-ttitle">${k.prio === 1 ? '<span class="w-urgent" aria-hidden="true">!</span> ' : ''}${k.kind === 'followup' ? '↩ ' : ''}${esc(k.title)}</span>
        <small class="muted">${[k.due ? esc(fmtDay(k.due)) + (k.time ? ' ' + esc(k.time) : '') : '', k.repeat ? esc(t('wRep_' + k.repeat)) : '', k.sub.length ? `${num(subDone)}/${num(k.sub.length)}` : '', p ? esc(p.name) : '', k.docs.length ? '📄 ' + num(k.docs.length) : ''].filter(Boolean).join(' · ')}</small></button></li>`;
  }
  _tasksHtml() {
    const b = W.taskBuckets(this.tasks);
    const sec = (key, list) => (list.length ? `<section class="w-sec w-b-${key}"><h3>${esc(t('wB_' + key))} (${num(list.length)})</h3><ul class="w-list">${list.map((k) => this._taskRow(k, true)).join('')}</ul></section>` : '');
    const any = this.tasks.length > 0;
    return `<section class="w-sec"><form class="w-add" data-add="task" id="w-quick"><input type="text" name="text" maxlength="300" placeholder="${esc(t('wTaskPh'))}" aria-label="${esc(t('wTaskPh'))}"><input type="date" name="date" aria-label="${esc(t('wDue'))}"><button type="submit" class="btn-primary">${esc(t('wAdd'))}</button></form></section>
      ${sec('overdue', b.overdue)}${sec('today', b.today)}${sec('week', b.week)}${sec('later', b.later)}${sec('noDate', b.noDate)}
      ${any ? '' : `<p class="muted w-empty">${esc(t('wNoTasks'))}</p>`}
      ${b.done.length ? `<details class="w-sec w-b-done"${this.showDone ? ' open' : ''}><summary>${esc(t('wB_done'))} (${num(b.done.length)})</summary><ul class="w-list">${b.done.slice(0, 100).map((k) => this._taskRow(k, true)).join('')}</ul></details>` : ''}`;
  }

  // ------------------------------------------------------------------ v2.5: today (briefing), priority inbox, weekly summary
  // All of it is worked out on the device from saved meetings, tasks, projects and document details: no AI request.
  _ctx() { return { events: this.c.events ? this.c.events() : [], tasks: this.tasks, projects: this.projects, docs: this._docs(), today: W.ymd(), now: Date.now() }; }
  _evRow(o, prep = true) {
    const e = o.ev;
    return `<li class="w-row"><button type="button" class="link-btn" data-ev="${esc(e.id)}" data-date="${esc(o.date)}">${esc(e.title || '?')}</button>
      <small class="muted">${esc(fmtDay(o.date))}${e.start ? ' ' + esc(e.start) : ''}${e.location ? ' · ' + esc(e.location) : ''}</small>${prep ? `<button type="button" class="btn-secondary w-prep" data-prep="${esc(e.id)}">${esc(t('wPrep'))}</button>` : ''}</li>`;
  }
  _dlRow(d) {
    const label = `<span class="k-kind">${esc(t('wTl_' + (d.kind === 'followup' ? 'task' : d.kind)))}</span>`;
    const title = d.kind === 'task' || d.kind === 'followup' ? `<button type="button" class="link-btn" data-edit="${esc(d.id)}">${d.kind === 'followup' ? '↩ ' : ''}${esc(d.title)}</button>` : d.kind === 'event' ? `<button type="button" class="link-btn" data-ev="${esc(d.id)}" data-date="${esc(d.date)}">${esc(d.title)}</button>` : `<span>${esc(d.title)}${d.project ? ` <small class="muted">(${esc(d.project)})</small>` : ''}</span>`;
    return `<li class="w-row">${label} ${title}<small class="muted">${esc(fmtDay(d.date))}${d.time ? ' ' + esc(d.time) : ''}</small></li>`;
  }
  _why(w) { return t('wWhy_' + w.k, { d: w.v ? fmtDay(w.v) : '' }); }
  _todayHtml() {
    const c = this._ctx(), b = B.dayBriefing(c);
    const evening = this.part ? this.part === 'evening' : new Date().getHours() >= 16;
    const sec = (id, title, inner, n) => (inner ? `<section class="w-sec" id="${id}"><h3>${esc(title)}${n != null ? ` (${num(n)})` : ''}</h3>${inner}</section>` : '');
    const ul = (rows) => (rows.length ? `<ul class="w-list">${rows.join('')}</ul>` : '');
    const docBtn = (id) => { const d = this._doc(id); return d ? `<button type="button" class="link-btn w-doc" data-doc="${esc(id)}">${esc(d.title || d.name || '?')}</button>` : ''; };
    const head = `<div class="w-bar"><b class="w-date">${esc(fmtDay(c.today))}</b><span class="w-grow"></span>
      <div class="seg"><button type="button" data-part="morning"${evening ? '' : ' class="on"'}>${esc(t('wMorning'))}</button><button type="button" data-part="evening"${evening ? ' class="on"' : ''}>${esc(t('wEvening'))}</button></div>
      <button type="button" class="btn-secondary" id="w-week">${esc(t('wWeekly'))}</button></div><p class="muted w-note">${esc(t('wBriefNote'))}</p>`;
    if (evening) {
      const e = B.eveningBriefing(c);
      return head + sec('w-e-done', t('wEDone'), ul(e.done.map((k) => this._taskRow(k, true))) || `<p class="muted">${esc(t('wNothing'))}</p>`, e.done.length)
        + sec('w-e-held', t('wEHeld'), ul(e.held.map((o) => this._evRow(o, false))), e.held.length)
        + sec('w-e-open', t('wEOpen'), ul(e.stillOpen.map((k) => this._taskRow(k, true))), e.stillOpen.length)
        + sec('w-e-tom', t('wETomorrow'), ul([...e.tomorrow.meetings.map((o) => this._evRow(o)), ...e.tomorrow.tasks.map((k) => this._taskRow(k, true))]) || `<p class="muted">${esc(t('wNothing'))}</p>`, e.tomorrow.meetings.length + e.tomorrow.tasks.length);
    }
    if (b.empty) return head + `<p class="muted w-empty">${esc(t('wTodayEmpty'))}</p>`;
    return head
      + sec('w-t-meet', t('wTMeetings'), ul(b.meetings.map((o) => this._evRow(o))) || `<p class="muted">${esc(t('wNoMeetings'))}</p>`, b.meetings.length)
      + sec('w-t-over', t('wB_overdue'), ul(b.overdue.map((d) => this._dlRow(d))), b.overdue.length)
      + sec('w-t-dead', t('wTDeadlines'), ul(b.deadlines.map((d) => this._dlRow(d))), b.deadlines.length)
      + sec('w-t-inbox', t('wTInbox'), ul(b.inbox.map((x) => `<li class="w-row">${docBtn(x.id)}<small class="muted w-why">${esc(x.why.map((w) => this._why(w)).join(' · '))}</small></li>`)), b.inbox.length)
      + sec('w-t-follow', t('wTFollow'), ul(b.followups.map((k) => this._taskRow(k, true))), b.followups.length)
      + sec('w-t-up', t('wTUpcoming'), ul(b.upcoming.map((o) => this._evRow(o))), b.upcoming.length)
      + sec('w-t-rel', t('wTRelevant'), ul(b.relevant.map((id) => `<li class="w-row">${docBtn(id)}</li>`)), b.relevant.length);
  }
  async showWeekly() {
    const w = B.weeklySummary(this._ctx());
    const li = (x) => `<li>${esc(x)}</li>`;
    const block = (title, items) => `<h4>${esc(title)} (${num(items.length)})</h4>${items.length ? `<ul>${items.join('')}</ul>` : `<p class="muted">${esc(t('wNothing'))}</p>`}`;
    await this.c.dialog({ title: t('wWeekly'), cancel: null, html: `<div class="w-weekly" id="w-weekly"><p class="muted">${esc(fmtDay(w.from))} – ${esc(fmtDay(w.to))} · ${esc(t('wBriefNote'))}</p>
      ${block(t('wEDone'), w.done.map((k) => li(k.title)))}
      ${block(t('wEHeld'), w.meetings.map((o) => li(`${fmtDay(o.date)} — ${o.ev.title}`)))}
      ${w.cancelled.length ? block(t('wWCancelled'), w.cancelled.map((e) => li(`${fmtDay(e.date)} — ${e.title}`))) : ''}
      ${block(t('wEOpen'), w.outstanding.map((k) => li(`${k.title} (${fmtDay(k.due)})`)))}
      ${block(t('wWNext'), w.next.map((o) => li(`${fmtDay(o.date)}${o.ev.start ? ' ' + o.ev.start : ''} — ${o.ev.title}`)))}
      <p class="muted">${esc(t('wWTotals', { docs: num(w.newDocs), open: num(w.openTotal) }))}</p></div>` });
  }

  /** What to have ready for one meeting: everything shown is a saved item; an AI briefing is a separate, explicit step. */
  async showPrep(eventId) {
    if (!this.loaded) await this.load();
    const c = this._ctx(), ev = c.events.find((e) => e.id === eventId);
    if (!ev) return;
    const p = B.meetingPrep(ev, c);
    const docBtn = (id) => { const d = this._doc(id); return d ? `<li><button type="button" class="link-btn" data-pdoc="${esc(id)}">${esc(d.title || d.name || '?')}</button></li>` : ''; };
    const block = (title, inner) => (inner ? `<h4>${esc(title)}</h4><ul>${inner}</ul>` : '');
    const askable = p.docs.filter((id) => { const d = this._doc(id); return d && (this.c.aiPerm ? this.c.aiPerm(d) : 'yes') !== 'never'; });
    const pr = this.c.dialog({ title: t('wPrepTitle'), ok: askable.length ? t('wPrepAsk') : t('ok'), cancel: askable.length ? t('wClose') : null, html: `<div class="w-prepbox" id="w-prepbox"><p><b>${esc(ev.title)}</b><br><span class="muted">${esc(fmtDay(ev.date))}${ev.start ? ' ' + esc(ev.start) : ''}${ev.location ? ' · ' + esc(ev.location) : ''}</span></p>
      ${block(t('wPrepInvitation'), p.invitation ? docBtn(p.invitation.id) : '')}
      ${block(t('wPrepAgenda'), p.agenda.map((a) => `<li>${esc(a)}</li>`).join(''))}
      ${block(t('wPrepDocs'), p.docs.filter((id) => !p.invitation || id !== p.invitation.id).map(docBtn).join(''))}
      ${block(t('wPrepPrevious'), p.previous.map((e) => `<li>${esc(fmtDay(e.date))} — ${esc(e.title)}${e.notes ? `<br><small class="muted">${esc(e.notes.slice(0, 200))}</small>` : ''}</li>`).join(''))}
      ${block(t('wDecisions'), p.decisions.map((d) => `<li>${esc(d.text)} <small class="muted">${esc(fmtDay(d.date))} · ${esc(d.project)}</small></li>`).join(''))}
      ${block(t('wIssues'), p.issues.map((i) => `<li>${esc(i.text)} <small class="muted">${esc(i.project)}</small></li>`).join(''))}
      ${block(t('wTasks'), p.tasks.map((k) => `<li>${esc(k.title)}${k.due ? ` <small class="muted">${esc(fmtDay(k.due))}</small>` : ''}</li>`).join(''))}
      ${!p.invitation && !p.docs.length && !p.previous.length && !p.tasks.length ? `<p class="muted">${esc(t('wPrepEmpty'))}</p>` : ''}
      ${askable.length ? `<p class="muted">${esc(t('wPrepAskNote', { n: num(askable.length) }))}</p>` : ''}</div>` });
    const box = document.getElementById('w-prepbox');
    let openId = null;
    if (box) box.onclick = (e) => { const b = e.target.closest('[data-pdoc]'); if (b) { openId = b.dataset.pdoc; document.getElementById('dialog-cancel').hidden ? document.getElementById('dialog-ok').click() : document.getElementById('dialog-cancel').click(); } };
    const r = await pr;
    if (openId) return this.c.openDoc(openId);
    if (r.ok && askable.length && this.c.askDocs) this.c.askDocs(askable, ev.title, t('wPrepQuestion', { title: ev.title }));
  }

  /** A letter that needs a reply or a check later: a task of kind «follow-up» linked to the document. */
  async addFollowUp(docId) {
    if (!this.loaded) await this.load();
    const d = this._doc(docId); if (!d) return;
    const r = await this.c.dialog({ title: t('wFollowUp'), ok: t('save'), html: `<div class="w-form"><p class="muted">${esc(t('wFollowUpNote'))}</p>
      <label>${esc(t('wTaskTitle'))}<input type="text" id="wfu-title" maxlength="300" value="${esc(t('wFollowUpTitle', { name: d.title || d.name || '' }))}"></label>
      <label>${esc(t('wDue'))}<input type="date" id="wfu-due" value="${esc(W.addDays(W.ymd(), 7))}"></label></div>` });
    if (!r.ok) return;
    const title = $('wfu-title').value.trim(); if (!title) return;
    await this.saveTask({ id: W.newId('t'), title, due: $('wfu-due').value, kind: 'followup', docs: [docId], project: (this.projectsOf(docId)[0] || {}).id || '' });
    this.c.toast(t('wFollowUpSaved'));
    if (this.isOpen) this.render();
  }

  /**
   * Suggested tasks from one document (one AI request, after the usual confidentiality check). The document's text is
   * the copy already read on this device. Every suggestion shows the words it rests on; a quote that is not found in
   * the text is marked and left unticked. Nothing is added until the user confirms.
   */
  async suggestTasks(docId) {
    if (!this.loaded) await this.load();
    const lib = this.c.library, d = this._doc(docId); if (!d) return;
    const rec = await lib.ensureText(docId);
    if (!rec || !rec.t || rec.source === 'none') { this.c.toast(t('wSugNoText'), 6000); return; }
    let data;
    this.c.busy(true, t('wSugBusy'));
    try { data = await this.c.withAiDocs([docId], () => this.c.postJson('api/tasks.php', { text: rec.t.slice(0, 14000), docName: (d.title || d.name || '').slice(0, 200), today: W.ymd(), noOpenDoc: true })); }
    catch (e) { this.c.busy(false); if (!(e && e.code === 'not_allowed')) this.c.toast(this.c.errText(e && e.code), 7000); return; }
    this.c.busy(false);
    const list = ((data && data.tasks) || []).map((x) => ({ ...x, ok: verifyQuote(x.quote, rec.t), dup: this.tasks.some((k) => !k.done && B.sameTask(k, { title: x.title, due: x.due })) }));
    if (!list.length) { await this.c.dialog({ title: t('wSugTitle'), html: `<p>${esc(t('wSugNone'))}</p>`, cancel: null }); return; }
    const r = await this.c.dialog({ title: t('wSugTitle'), ok: t('wSugAdd'), html: `<p class="muted">${esc(t('wSugNote', { cut: rec.t.length > 14000 ? t('wSugCut') : '' }))}</p><ul class="w-pick w-sug" id="ws-list">${list.map((x, i) => `<li class="${x.ok ? '' : 'bad'}">
      <label class="k-check"><input type="checkbox" value="${i}"${x.ok && !x.dup ? ' checked' : ''}> <span><b>${esc(x.title)}</b>${x.due ? ` — ${esc(fmtDay(x.due))} <small class="muted">(${esc(t('wSugDateCheck'))})</small>` : ''}</span></label>
      <p class="k-quote${x.ok ? '' : ' bad'}">«${esc(x.quote)}» <span class="k-ver">${esc(t(x.ok ? 'kQuoteOk' : 'kQuoteBad'))}</span></p>
      ${x.note ? `<small class="muted">${esc(x.note)}</small>` : ''}${x.dup ? `<small class="muted">${esc(t('wSugDup'))}</small>` : ''}</li>`).join('')}</ul>` });
    if (!r.ok) return;
    const picked = [...document.querySelectorAll('#ws-list input:checked')].map((x) => list[+x.value]);
    const project = (this.projectsOf(docId)[0] || {}).id || '';
    for (const x of picked) await this.saveTask({ id: W.newId('t'), title: x.title, due: x.due, kind: x.kind === 'reply' ? 'followup' : 'task', docs: [docId], project, src: { doc: docId, quote: x.quote }, note: x.note || '' });
    if (picked.length) this.c.toast(t('wSugAdded', { n: num(picked.length) }));
    if (this.isOpen) this.render();
  }

  // ------------------------------------------------------------------ dialogs
  async editProject(p) {
    const cur = p || { name: '', desc: '', status: 'active', ai: 'normal' };
    const r = await this.c.dialog({ title: t(p ? 'wEditProject' : 'wNewProject'), ok: t('save'), html: `<div class="w-form">
      <label>${esc(t('wName'))}<input type="text" id="wf-name" maxlength="160" value="${esc(cur.name)}"></label>
      <label>${esc(t('wDesc'))}<textarea id="wf-desc" rows="2" maxlength="2000">${esc(cur.desc)}</textarea></label>
      <label>${esc(t('wStatus'))}<select id="wf-status">${W.P_STATUS.map((v) => `<option value="${v}"${cur.status === v ? ' selected' : ''}>${esc(t('wSt_' + v))}</option>`).join('')}</select></label>
      <label>${esc(t('wAiRule'))}<select id="wf-ai">${W.P_AI.map((v) => `<option value="${v}"${cur.ai === v ? ' selected' : ''}>${esc(t('wAi_' + v))}</option>`).join('')}</select></label>
      <p class="muted">${esc(t('wAiRuleNote'))}</p>
      ${p ? `<label class="k-check"><input type="checkbox" id="wf-del"> ${esc(t('wDeleteProject'))}</label>` : ''}</div>` });
    if (!r.ok) return null;
    if (p && $('wf-del') && $('wf-del').checked) {
      const n = this.tasks.filter((k) => k.project === p.id).length;
      const y = await this.c.dialog({ title: t('wDeleteProject'), html: `<p>${esc(t('wDeleteProjectAsk', { name: p.name, n: num(n) }))}</p>`, ok: t('wDeleteProject'), danger: true });
      if (!y.ok) return null;
      this.w.projects = this.w.projects.filter((x) => x.id !== p.id);
      this.w.tasks = this.w.tasks.map((k) => (k.project === p.id ? { ...k, project: '', updatedAt: Date.now() } : k));   // tasks are kept, unfiled
      this.pid = null; await this.save(); this.render(); return null;
    }
    const name = $('wf-name').value.trim();
    if (!name) { this.c.toast(t('wNameNeeded')); return null; }
    const n = await this.saveProject({ ...(p || { id: W.newId('p') }), name, desc: $('wf-desc').value, status: $('wf-status').value, ai: $('wf-ai').value });
    if (!p) this.pid = n.id;
    this.render(); return n;
  }

  async editTask(k) {
    const subs = k.sub.map((s) => s.title).join('\n');
    const r = await this.c.dialog({ title: t('wEditTask'), ok: t('save'), html: `<div class="w-form">
      <label>${esc(t('wTaskTitle'))}<input type="text" id="wt-title" maxlength="400" value="${esc(k.title)}"></label>
      <div class="w-two"><label>${esc(t('wDue'))}<input type="date" id="wt-due" value="${esc(k.due)}"></label><label>${esc(t('wTime'))}<input type="time" id="wt-time" value="${esc(k.time)}"></label></div>
      <label>${esc(t('wRemind'))}<select id="wt-rem">${[['', 'wRem_none'], ['0', 'wRem_0'], ['30', 'wRem_30'], ['60', 'wRem_60'], ['1440', 'wRem_1440'], ['2880', 'wRem_2880'], ['10080', 'wRem_10080']].map(([v, l]) => `<option value="${v}"${String(k.remind[0] ?? '') === v ? ' selected' : ''}>${esc(t(l))}</option>`).join('')}</select><small class="muted">${esc(t('wRemindNote'))}</small></label>
      <div class="w-two"><label>${esc(t('wPrio'))}<select id="wt-prio">${W.PRIO.map((v) => `<option value="${v}"${k.prio === v ? ' selected' : ''}>${esc(t('wPrio_' + v))}</option>`).join('')}</select></label>
        <label>${esc(t('wRepeat'))}<select id="wt-rep">${W.REPEAT.map((v) => `<option value="${v}"${k.repeat === v ? ' selected' : ''}>${esc(t('wRep_' + (v || 'none')))}</option>`).join('')}</select></label></div>
      <label>${esc(t('wProject'))}<select id="wt-proj"><option value="">${esc(t('wNoProject'))}</option>${this.projects.map((p) => `<option value="${esc(p.id)}"${k.project === p.id ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>
      <label>${esc(t('wSubtasks'))}<textarea id="wt-sub" rows="3" placeholder="${esc(t('wSubtasksPh'))}">${esc(subs)}</textarea></label>
      <label>${esc(t('wNote'))}<textarea id="wt-note" rows="2" maxlength="4000">${esc(k.note)}</textarea></label>
      ${k.sub.length ? `<fieldset class="w-subs"><legend>${esc(t('wSubDone'))}</legend>${k.sub.map((s) => `<label class="k-check"><input type="checkbox" class="wt-subdone" data-id="${esc(s.id)}"${s.done ? ' checked' : ''}> ${esc(s.title)}</label>`).join('')}</fieldset>` : ''}
      ${k.src ? `<p class="k-quote">${esc(t('wFromDoc'))} «${esc(k.src.quote)}»${k.src.doc ? ` <button type="button" class="link-btn" id="wt-src">${esc((this._doc(k.src.doc) || {}).title || t('libOpen'))}</button>` : ''}</p>` : ''}
      ${k.docs.length ? `<p class="muted">📄 ${k.docs.map((id) => esc((this._doc(id) || {}).title || '?')).join(', ')}</p>` : ''}
      <label class="k-check"><input type="checkbox" id="wt-del"> ${esc(t('wDeleteTask'))}</label></div>` });
    if (!r.ok) return;
    if ($('wt-del').checked) {
      const y = await this.c.dialog({ title: t('wDeleteTask'), html: `<p>${esc(t('wDeleteTaskAsk', { name: k.title }))}</p>`, ok: t('wDeleteTask'), danger: true });
      if (y.ok) { this.w.tasks = this.w.tasks.filter((x) => x.id !== k.id); await this.save(); this.render(); }
      return;
    }
    const ticked = new Map([...document.querySelectorAll('.wt-subdone')].map((x) => [x.dataset.id, x.checked]));
    const old = new Map(k.sub.map((s) => [s.title, s]));
    const sub = $('wt-sub').value.split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 50).map((title) => { const o = old.get(title); return o ? { ...o, done: ticked.has(o.id) ? ticked.get(o.id) : o.done } : { id: W.newId('s'), title, done: false }; });
    await this.saveTask({ ...k, title: $('wt-title').value.trim() || k.title, due: $('wt-due').value, time: $('wt-time').value, prio: +$('wt-prio').value, repeat: $('wt-rep').value, project: $('wt-proj').value, note: $('wt-note').value, sub,
      remind: $('wt-rem').value === '' ? [] : [+$('wt-rem').value, ...k.remind.slice(1)] });
    this.render();
  }

  /** Tick documents to add to a project (search by name; nothing is moved or copied). */
  async pickDocs(p) {
    const have = new Set(p.docs);
    const docs = (this.c.library.docs || []).filter((d) => !have.has(d.id));
    if (!docs.length) { this.c.toast(t('wNoMoreDocs')); return; }
    const pr = this.c.dialog({ title: t('wAddDocs'), ok: t('wAdd'), html: `<div class="w-form"><input type="search" id="wp-q" placeholder="${esc(t('libSearch'))}" aria-label="${esc(t('libSearch'))}">
      <ul class="w-pick" id="wp-list">${docs.map((d) => `<li data-h="${esc(((d.title || '') + ' ' + (d.name || '') + ' ' + (d.folder || '') + ' ' + (d.tags || []).join(' ')).toLowerCase())}"><label class="k-check"><input type="checkbox" value="${esc(d.id)}"> <span>${esc(d.title || d.name || '?')}</span> <small class="muted">${esc(d.folder || '')}</small></label></li>`).join('')}</ul></div>` });
    const q = $('wp-q');
    if (q) q.oninput = () => { const v = q.value.trim().toLowerCase(); for (const li of $('wp-list').children) li.hidden = !!v && !li.dataset.h.includes(v); };
    const r = await pr;
    if (!r.ok) return;
    const ids = [...document.querySelectorAll('#wp-list input:checked')].map((x) => x.value);
    if (ids.length) { await this.addDocs(p.id, ids); this.render(); this.c.toast(t('wDocsAdded', { n: num(ids.length) })); }
  }
  /** Add this document to a project (from the library menu). */
  async fileDoc(docId) {
    if (!this.loaded) await this.load();
    const items = this.projects.filter((p) => p.status !== 'done').map((p) => [p.id, (p.docs.includes(docId) ? '✓ ' : '') + p.name]);
    const a = await this.c.actionSheet(t('wAddToProject'), [...items, ['+', '＋ ' + t('wNewProject')]], t('wAddToProjectNote'));
    if (!a) return;
    let p = a === '+' ? await this.editProject(null) : this.project(a);
    if (!p) return;
    if (p.docs.includes(docId)) { this.c.toast(t('wAlreadyIn', { name: p.name })); return; }
    await this.addDocs(p.id, [docId]);
    this.c.toast(t('wAddedTo', { name: p.name }));
    if (this.isOpen) this.render();
  }
  async pickEvent(p) {
    const today = W.ymd(), have = new Set(p.events);
    const evs = (this.c.events ? this.c.events() : []).filter((e) => e.date && !have.has(e.id)).sort((a, b) => Math.abs(Date.parse(a.date) - Date.parse(today)) - Math.abs(Date.parse(b.date) - Date.parse(today))).slice(0, 40);
    if (!evs.length) { this.c.toast(t('wNoEvents')); return; }
    const a = await this.c.actionSheet(t('wAddEvent'), evs.map((e) => [e.id, `${fmtDay(e.date)}${e.start ? ' ' + e.start : ''} — ${e.title || '?'}`]));
    if (a) { await this.saveProject({ ...p, events: [...p.events, a] }); this.render(); }
  }
  /** Documents in the library that look related to this project's documents but are not in it (worked out on the device). */
  async suggestRelated(p) {
    const lib = this.c.library, inP = new Set(p.docs);
    const items = [];
    for (const d of lib.docs || []) items.push({ id: d.id, text: await lib._text(d.id), tags: d.tags, folder: d.folder, title: d.title || d.name });
    const grams = new Map(items.map((x) => [x.id, DI.grams(x.text || '', 2500)]));
    const found = new Map();
    for (const x of items.filter((i) => inP.has(i.id) && i.text)) {
      for (const r of DI.related(x, items, { limit: 6, gramsOf: (it) => grams.get(it.id) || new Set() })) {
        if (inP.has(r.id)) continue;
        const o = found.get(r.id);
        if (!o || o.score < r.score) found.set(r.id, { ...r, from: x.title });
      }
    }
    const list = [...found.values()].sort((a, b) => b.score - a.score).slice(0, 12);
    if (!list.length) { await this.c.dialog({ title: t('wRelated'), html: `<p>${esc(t('wNoRelated'))}</p>`, cancel: null }); return; }
    const why = (w) => w.map((x) => t('rel_' + x.k, { v: x.k === 'similar' ? num(x.v) : x.v })).join(' · ');
    const r = await this.c.dialog({ title: t('wRelated'), ok: t('wAdd'), html: `<p class="muted">${esc(t('wRelatedNote'))}</p><ul class="w-pick" id="wr-list">${list.map((x) => `<li><label class="k-check"><input type="checkbox" value="${esc(x.id)}"> <span>${esc((this._doc(x.id) || {}).title || '?')}</span></label><small class="muted">${esc(why(x.why))} ← ${esc(x.from)}</small></li>`).join('')}</ul>` });
    if (!r.ok) return;
    const ids = [...document.querySelectorAll('#wr-list input:checked')].map((x) => x.value);
    if (ids.length) { await this.addDocs(p.id, ids); this.render(); this.c.toast(t('wDocsAdded', { n: num(ids.length) })); }
  }

  // ------------------------------------------------------------------ events
  _bind() {
    const root = $('wview'); if (!root) return;
    root.addEventListener('click', async (e) => {
      const b = e.target.closest('button'); if (!b) return;
      const p = this.pid ? this.project(this.pid) : null;
      if (b.dataset.wtab === 'write') return this.c.openWriter();
      if (b.dataset.wtab) { this.tab = b.dataset.wtab; return this.render(); }
      if (b.dataset.part) { this.part = b.dataset.part; return this.render(); }
      if (b.id === 'w-week') return this.showWeekly();
      if (b.dataset.prep) return this.showPrep(b.dataset.prep);
      if (b.dataset.ev && this.c.openEvent && !(this.pid && this.tab === 'projects')) return this.c.openEvent(b.dataset.ev, b.dataset.date);
      if (b.id === 'w-new') return this.editProject(null);
      if (b.dataset.open) { this.pid = b.dataset.open; this.render(); root.scrollTop = 0; return; }
      if (b.id === 'w-back') { this.pid = null; return this.render(); }
      if (b.dataset.edit) { const k = this.tasks.find((x) => x.id === b.dataset.edit); if (k) await this.editTask(k); return; }
      if (b.dataset.doc) return this.c.openDoc(b.dataset.doc);
      if (!p) return;
      if (b.id === 'w-edit') return this.editProject(p);
      if (b.id === 'w-adddocs') return this.pickDocs(p);
      if (b.id === 'w-related') return this.suggestRelated(p);
      if (b.id === 'w-addev') return this.pickEvent(p);
      if (b.id === 'w-ask') return this.c.askProject(p, 'ask');
      if (b.id === 'w-sum') return this.c.askProject(p, 'summary');
      if (b.dataset.ev && this.c.openEvent) return this.c.openEvent(b.dataset.ev, b.dataset.date);
      if (b.dataset.rm) {
        const k = b.dataset.rm, id = b.dataset.id;
        let w;
        if (k === 'docs' || k === 'events') w = this.saveProject({ ...p, [k]: p[k].filter((x) => x !== id) });     // only the link is removed
        else {
          const it = p[k].find((x) => x.id === id);
          const y = await this.c.dialog({ title: t('wDelete'), html: `<p>${esc(t('wDeleteItemAsk', { name: (it && (it.title || it.text)) || '' }))}</p>`, ok: t('wDelete'), danger: true });
          if (!y.ok) return;
          w = this.saveProject({ ...p, [k]: p[k].filter((x) => x.id !== id) });
        }
        this.render(); return w;
      }
    });
    root.addEventListener('change', async (e) => {
      const x = e.target;
      if (x.dataset && x.dataset.tick) {
        let w;
        if (x.dataset.tick === 'task') w = this.toggleTask(x.dataset.id);
        else { const p = this.project(this.pid); if (!p) return; w = this.saveProject({ ...p, [x.dataset.tick]: p[x.dataset.tick].map((m) => (m.id === x.dataset.id ? { ...m, done: x.checked } : m)) }); }
        this.render(); await w;
      }
    });
    root.addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.target.closest('form[data-add]'); if (!f) return;
      const text = f.elements.text.value.trim(), date = f.elements.date ? f.elements.date.value : '';
      if (!text) return;
      const kind = f.dataset.add, p = this.tab === 'projects' && this.pid ? this.project(this.pid) : null;
      // the change is in memory at once and the screen is redrawn before the (encrypted) write finishes, so the
      // next entry can be typed straight away
      let w = null;
      if (kind === 'task') w = this.saveTask({ id: W.newId('t'), title: text, due: date, project: p ? p.id : '' });
      else if (p && kind === 'milestones') w = this.saveProject({ ...p, milestones: [...p.milestones, { id: W.newId('m'), title: text, date, done: false }] });
      else if (p && kind === 'decisions') w = this.saveProject({ ...p, decisions: [...p.decisions, { id: W.newId('c'), text, date: date || W.ymd() }] });
      else if (p && kind === 'issues') w = this.saveProject({ ...p, issues: [...p.issues, { id: W.newId('i'), text, done: false }] });
      this.render(); await w;
    });
    let nt = null;
    root.addEventListener('input', (e) => {
      if (e.target.id !== 'w-notes') return;
      const pid = this.pid, val = e.target.value;
      clearTimeout(nt);
      nt = setTimeout(async () => { const p = this.project(pid); if (!p) return; const i = this.w.projects.indexOf(p); this.w.projects[i] = { ...p, notes: val.slice(0, 20000), updatedAt: Date.now() }; if (await this.save()) { const s = $('w-notes-state'); if (s) s.textContent = t('saved'); } }, 700);
    });
  }
}
