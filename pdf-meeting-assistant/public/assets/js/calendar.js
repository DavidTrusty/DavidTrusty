// ChandyDocument v2.0 — personal calendar (ប្រតិទិន).
// Events are stored only in the encrypted on-device library (vault kv 'calendar'), saved through
// Library like notes and conversations. Nothing is sent anywhere. Reminders run while the app is open
// (in-app banner + system notification where permitted); for reminders while closed the user exports
// events to the device's own calendar (.ics).
import { getLang, num } from './i18n.js';
import * as C from './calcore.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const S = {
  km: {
    calendar: 'ប្រតិទិន', month: 'ខែ', week: 'សប្តាហ៍', day: 'ថ្ងៃ', upcoming: 'ខាងមុខ', today: 'ថ្ងៃនេះ', add: 'បន្ថែម', scan: 'ស្កេនកាលវិភាគ',
    search: 'ស្វែងរកការប្រជុំ…', prev: 'មុន', next: 'បន្ទាប់', none: 'គ្មានការប្រជុំ', noneUpcoming: 'គ្មានការប្រជុំខាងមុខ', allDay: 'ពេញមួយថ្ងៃ', more: 'ច្រើនទៀត {n}',
    title: 'ចំណងជើង', date: 'កាលបរិច្ឆេទ', endDate: 'ដល់ថ្ងៃ (បើច្រើនថ្ងៃ)', start: 'ម៉ោងចាប់ផ្តើម', end: 'ម៉ោងបញ្ចប់', location: 'ទីកន្លែង', room: 'បន្ទប់ប្រជុំ',
    organizer: 'អង្គភាពរៀបចំ', chair: 'អធិបតី', participants: 'អ្នកចូលរួម (មួយបន្ទាត់ម្នាក់)', agenda: 'របៀបវារៈ (មួយបន្ទាត់មួយចំណុច)', instructions: 'ការណែនាំសំខាន់ៗ',
    refNo: 'លេខលិខិត', notes: 'កំណត់សម្គាល់', category: 'ប្រភេទ', recur: 'ធ្វើម្តងទៀត', until: 'រហូតដល់', reminders: 'រំលឹក', doc: 'ឯកសារដើម',
    cat_meeting: 'ការប្រជុំ', cat_event: 'ព្រឹត្តិការណ៍', cat_personal: 'ផ្ទាល់ខ្លួន', cat_deadline: 'ផុតកំណត់',
    r_none: 'មិនធ្វើម្តងទៀត', r_daily: 'រៀងរាល់ថ្ងៃ', r_weekly: 'រៀងរាល់សប្តាហ៍', r_monthly: 'រៀងរាល់ខែ', r_yearly: 'រៀងរាល់ឆ្នាំ',
    m0: 'ពេលចាប់ផ្តើម', m15: '១៥ នាទីមុន', m30: '៣០ នាទីមុន', m60: '១ ម៉ោងមុន', m1440: '១ ថ្ងៃមុន',
    save: 'រក្សាទុក', edit: 'កែ', del: 'លុបចេញ', cancelEv: 'សម្គាល់ថាលុបចោល', restore: 'ស្តារការប្រជុំវិញ', openDoc: 'បើកឯកសារដើម', exportOne: 'បញ្ចូលទៅប្រតិទិនទូរស័ព្ទ (.ics)',
    exportAll: 'នាំចេញការប្រជុំខាងមុខ (.ics)', close: 'បិទ', newEvent: 'ការប្រជុំថ្មី', editEvent: 'កែការប្រជុំ', cancelled: 'បានលុបចោល',
    conflict: 'ជាន់ម៉ោងជាមួយ៖ {t}', aiMade: 'បង្កើតដោយ AI ពីឯកសារ — សូមពិនិត្យជាមួយឯកសារដើម', uncertain: 'ព័ត៌មានមិនច្បាស់៖ {f}', fromDoc: 'ពីឯកសារ',
    needTitle: 'សូមបញ្ចូលចំណងជើង', needDate: 'សូមបញ្ចូលកាលបរិច្ឆេទ', endBeforeStart: 'ម៉ោងបញ្ចប់មុនម៉ោងចាប់ផ្តើម', delConfirm: 'លុបការប្រជុំនេះចេញពីប្រតិទិនទាំងស្រុង?',
    cancelConfirm: 'សម្គាល់ការប្រជុំនេះថាបានលុបចោល? វានៅតែបង្ហាញក្នុងប្រវត្តិ។', saved: 'បានរក្សាទុកក្នុងប្រតិទិន', deleted: 'បានលុបចេញ', history: 'ប្រវត្តិផ្លាស់ប្តូរ',
    h_created: 'បានបង្កើត', h_edited: 'បានកែ', h_cancelled: 'បានលុបចោល', h_restored: 'បានស្តារវិញ', h_rescheduled: 'បានផ្លាស់ពី {d}', h_updated: 'បានបន្ថែមព័ត៌មានពីលិខិតថ្មី',
    needLib: 'ប្រតិទិនរក្សាទុកការប្រជុំក្នុងឧបករណ៍នេះ ដោយអ៊ិនគ្រីប។ សូមបើកការរក្សាទុកក្នុងឧបករណ៍ជាមុនសិន។', enableLib: 'បើកការរក្សាទុកក្នុងឧបករណ៍នេះ',
    notifOn: 'បើកការជូនដំណឹង', notifOnDone: 'ការជូនដំណឹងបានបើក', notifBlocked: 'ឧបករណ៍នេះមិនអនុញ្ញាតការជូនដំណឹង។ ការរំលឹកនឹងបង្ហាញក្នុងកម្មវិធីពេលបើក។',
    notifTitles: 'បង្ហាញចំណងជើងការប្រជុំក្នុងការជូនដំណឹង', remindHelp: 'ការរំលឹកដំណើរការពេល ChandyDocument បើកនៅលើឧបករណ៍។ ដើម្បីទទួលការរំលឹកពេលបិទកម្មវិធី សូមបញ្ចូលការប្រជុំទៅប្រតិទិនទូរស័ព្ទ (.ics)។',
    soon: 'ការប្រជុំឆាប់ៗ', at: 'ម៉ោង {t}', inMin: 'ក្នុងរយៈពេល {n} នាទីទៀត', startsNow: 'ចាប់ផ្តើមឥឡូវនេះ', tomorrow: 'ថ្ងៃស្អែក', privateNotif: 'អ្នកមានការប្រជុំនៅម៉ោង {t}',
    menu: 'ជម្រើសប្រតិទិន', loadFailed: 'មិនអាចអានប្រតិទិនដែលបានរក្សាទុកបានទេ។ ទិន្នន័យនៅដដែល មិនត្រូវបានលុបឡើយ។ សូមចាក់សោ ហើយបើកម្តងទៀត។', results: 'លទ្ធផល {n}', noResults: 'រកមិនឃើញការប្រជុំ', past: 'កន្លងផុត', open: 'បើក', dismiss: 'យល់ហើយ', now: 'ឥឡូវនេះ',
  },
  en: {
    calendar: 'Calendar', month: 'Month', week: 'Week', day: 'Day', upcoming: 'Upcoming', today: 'Today', add: 'Add', scan: 'Scan a schedule',
    search: 'Search meetings…', prev: 'Previous', next: 'Next', none: 'No meetings', noneUpcoming: 'No upcoming meetings', allDay: 'All day', more: '{n} more',
    title: 'Title', date: 'Date', endDate: 'Until (multi-day)', start: 'Start time', end: 'End time', location: 'Location', room: 'Meeting room',
    organizer: 'Organiser', chair: 'Chairperson', participants: 'Participants (one per line)', agenda: 'Agenda (one item per line)', instructions: 'Important instructions',
    refNo: 'Reference number', notes: 'Notes', category: 'Category', recur: 'Repeat', until: 'Until', reminders: 'Remind me', doc: 'Original document',
    cat_meeting: 'Meeting', cat_event: 'Event', cat_personal: 'Personal', cat_deadline: 'Deadline',
    r_none: 'Does not repeat', r_daily: 'Every day', r_weekly: 'Every week', r_monthly: 'Every month', r_yearly: 'Every year',
    m0: 'At start', m15: '15 minutes before', m30: '30 minutes before', m60: '1 hour before', m1440: '1 day before',
    save: 'Save', edit: 'Edit', del: 'Delete', cancelEv: 'Mark as cancelled', restore: 'Restore meeting', openDoc: 'Open original document', exportOne: 'Add to phone calendar (.ics)',
    exportAll: 'Export upcoming meetings (.ics)', close: 'Close', newEvent: 'New meeting', editEvent: 'Edit meeting', cancelled: 'Cancelled',
    conflict: 'Overlaps with: {t}', aiMade: 'Created by AI from a document — please check against the original', uncertain: 'Uncertain: {f}', fromDoc: 'From document',
    needTitle: 'Please enter a title', needDate: 'Please enter a date', endBeforeStart: 'End time is before start time', delConfirm: 'Delete this meeting from the calendar completely?',
    cancelConfirm: 'Mark this meeting as cancelled? It stays visible in the history.', saved: 'Saved to the calendar', deleted: 'Deleted', history: 'Change history',
    h_created: 'Created', h_edited: 'Edited', h_cancelled: 'Cancelled', h_restored: 'Restored', h_rescheduled: 'Moved from {d}', h_updated: 'Details added from a new letter',
    needLib: 'The calendar keeps meetings on this device, encrypted. Please switch on saving on this device first.', enableLib: 'Switch on saving on this device',
    notifOn: 'Turn on notifications', notifOnDone: 'Notifications are on', notifBlocked: 'This device does not allow notifications. Reminders will show inside the app while it is open.',
    notifTitles: 'Show meeting titles in notifications', remindHelp: 'Reminders work while ChandyDocument is open on the device. To be reminded while it is closed, add meetings to the phone calendar (.ics).',
    soon: 'Meeting soon', at: 'at {t}', inMin: 'in {n} minutes', startsNow: 'starting now', tomorrow: 'Tomorrow', privateNotif: 'You have a meeting at {t}',
    menu: 'Calendar options', loadFailed: 'The saved calendar could not be read. It is kept, not deleted. Please lock and unlock again.', results: '{n} results', noResults: 'No meetings found', past: 'Past', open: 'Open', dismiss: 'OK', now: 'Now',
  },
};
const T = (k, v) => { let s = (S[getLang()] || S.km)[k] ?? S.km[k] ?? k; if (v) for (const [a, b] of Object.entries(v)) s = s.replace('{' + a + '}', b); return s; };
const DAYS = { km: ['អាទិត្យ', 'ចន្ទ', 'អង្គារ', 'ពុធ', 'ព្រហស្បតិ៍', 'សុក្រ', 'សៅរ៍'], en: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] };
const DSHORT = { km: ['អា', 'ច', 'អ', 'ព', 'ព្រ', 'សុ', 'ស'], en: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] };
const MONTHS = { km: ['មករា', 'កុម្ភៈ', 'មីនា', 'មេសា', 'ឧសភា', 'មិថុនា', 'កក្កដា', 'សីហា', 'កញ្ញា', 'តុលា', 'វិច្ឆិកា', 'ធ្នូ'], en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'] };
const L = () => (getLang() === 'en' ? 'en' : 'km');
export const fmtTime = (hm) => (hm ? (L() === 'km' ? num(hm) : hm) : '');
export function fmtDate(ymd, { weekday = true, year = true } = {}) {
  if (!ymd) return '';
  const [y, m, d] = ymd.split('-').map(Number), w = C.weekday(ymd);
  if (L() === 'km') return `${weekday ? 'ថ្ងៃ' + DAYS.km[w] + ' ' : ''}ទី${num(d)} ខែ${MONTHS.km[m - 1]}${year ? ' ឆ្នាំ' + num(y) : ''}`;
  return `${weekday ? DAYS.en[w] + ', ' : ''}${d} ${MONTHS.en[m - 1]}${year ? ' ' + y : ''}`;
}
const timeRange = (e) => (e.start ? fmtTime(e.start) + (e.end ? '–' + fmtTime(e.end) : '') : T('allDay'));

export class Calendar {
  /**
   * @param {object} c {library, dialog, toast, openDoc(id,page), scanSchedule(), onChange()}
   */
  constructor(c) {
    this.c = c;
    this.events = [];
    this.fired = {};
    this.prefs = { notifTitles: false };
    this.loaded = false;
    this.view = 'month';
    this.cursor = C.todayIn();
    this.selected = C.todayIn();
    this.query = '';
    this.lastCheck = Date.now();
    this.alerts = [];
    this._bind();
  }

  // ------------------------------------------------------------------ storage (through Library, encrypted)
  get ready() { return !!(this.c.library && this.c.library.active); }
  /** What Library saves; null (= write nothing) if the stored calendar could not be read, so it is never overwritten. */
  snapshot() { return this.loadFailed || !this.loaded ? null : { v: 1, events: this.events, fired: this.fired, prefs: this.prefs, at: Date.now() }; }
  load(data, failed = false) {
    this.loadFailed = !!failed;
    if (failed) this.c.toast(T('loadFailed'), 8000);
    this.events = data && Array.isArray(data.events) ? data.events.map((e) => C.normalizeEvent(e)) : [];
    this.fired = data && data.fired && typeof data.fired === 'object' ? data.fired : {};
    this.prefs = { notifTitles: !!(data && data.prefs && data.prefs.notifTitles) };
    this.loaded = true;
    this.render();
    if (this.c.onChange) this.c.onChange();
  }
  onLock() { this.events = []; this.fired = {}; this.loaded = false; this.close(); this._hideAlert(); }
  _dirty() { if (this.c.library) this.c.library.markCalDirty(); this.render(); if (this.c.onChange) this.c.onChange(); }

  /** Add or replace an event; records a history line. Returns the stored event. */
  upsert(e, histKey = null, histArg = null) {
    if (this.loadFailed || !this.loaded) { this.c.toast(T('loadFailed'), 6000); return null; }
    const now = Date.now();
    const i = this.events.findIndex((x) => x.id === e.id);
    const ev = C.normalizeEvent({ ...e, updatedAt: now, createdAt: i >= 0 ? this.events[i].createdAt : now });
    ev.history = [...(i >= 0 ? this.events[i].history || [] : []), { at: now, k: histKey || (i >= 0 ? 'h_edited' : 'h_created'), a: histArg }].slice(-30);
    if (i >= 0) this.events[i] = ev; else this.events.push(ev);
    this._dirty();
    return ev;
  }
  remove(id) { this.events = this.events.filter((e) => e.id !== id); this._dirty(); }
  get(id) { return this.events.find((e) => e.id === id) || null; }
  occurrencesOn(ymd) { return C.expand(this.events, ymd, ymd); }
  upcoming(days = 30, from = C.todayIn()) {
    const now = C.nowHMIn();
    return C.expand(this.events, from, C.addDays(from, days), { includeCancelled: false })
      .filter((o) => o.date > from || !o.ev.start || (C.minutes(o.ev.end) ?? (C.minutes(o.ev.start) + 60)) > C.minutes(now));
  }

  // ------------------------------------------------------------------ view
  open(opts = {}) {
    if (opts.date) { this.cursor = opts.date; this.selected = opts.date; }
    if (opts.view) this.view = opts.view;
    $('calview').hidden = false;
    document.getElementById('app').classList.add('view-cal');
    this.render();
    if (opts.eventId) { const ev = this.get(opts.eventId); if (ev) this.showEvent(ev, opts.date || ev.date); }
  }
  close() {
    if ($('calview')) $('calview').hidden = true;
    document.getElementById('app')?.classList.remove('view-cal');
    this._closeSheet();
  }
  get isOpen() { return !!$('calview') && !$('calview').hidden; }

  render() {
    if (!this.isOpen) return;
    const lib = this.c.library;
    $('cal-need-lib').hidden = this.ready;
    $('cal-main').hidden = !this.ready;
    if (!this.ready) { $('cal-need-lib-text').textContent = T('needLib'); $('cal-enable').textContent = T('enableLib'); $('cal-enable').hidden = !!(lib && lib.exists); return; }
    this._renderHead();
    const body = $('cal-body');
    if (this.query.trim()) body.innerHTML = this._renderSearch();
    else if (this.view === 'month') body.innerHTML = this._renderMonth();
    else if (this.view === 'week') body.innerHTML = this._renderWeek();
    else if (this.view === 'day') body.innerHTML = this._renderDayList(this.selected, true);
    else body.innerHTML = this._renderUpcoming(60);
    body.dataset.view = this.query.trim() ? 'search' : this.view;
    $('cal-side').innerHTML = `<h3>${esc(fmtDate(this.selected))}</h3>${this._renderDayList(this.selected, false)}`;
  }

  _renderHead() {
    $('cal-title').textContent = T('calendar');
    $('cal-mode').querySelectorAll('button').forEach((b) => { b.textContent = T(b.dataset.v); b.setAttribute('aria-pressed', String(b.dataset.v === this.view && !this.query.trim())); });
    $('cal-today').textContent = T('today');
    $('cal-prev').setAttribute('aria-label', T('prev')); $('cal-next').setAttribute('aria-label', T('next'));
    $('cal-add-label').textContent = T('add'); $('cal-scan-label').textContent = T('scan');
    $('cal-search').placeholder = T('search');
    $('cal-menu').setAttribute('aria-label', T('menu'));
    const [y, m] = this.cursor.split('-').map(Number);
    let label = '';
    if (this.view === 'month') label = L() === 'km' ? `ខែ${MONTHS.km[m - 1]} ${num(y)}` : `${MONTHS.en[m - 1]} ${y}`;
    else if (this.view === 'week') { const s = this._weekStart(this.cursor), e = C.addDays(s, 6); label = `${fmtDate(s, { weekday: false, year: false })} – ${fmtDate(e, { weekday: false })}`; }
    else if (this.view === 'day') label = fmtDate(this.selected);
    else label = T('upcoming');
    $('cal-label').textContent = label;
    const nav = this.view !== 'upcoming';
    $('cal-prev').hidden = !nav; $('cal-next').hidden = !nav;
  }

  _weekStart(ymd) { return C.addDays(ymd, -((C.weekday(ymd) + 6) % 7)); }   // weeks start on Monday

  _evButton(o, { compact = false } = {}) {
    const e = o.ev, conflict = this._conflictOf(o);
    const cls = `cal-ev cat-${e.category}${e.status === 'cancelled' ? ' is-cancelled' : ''}${conflict ? ' has-conflict' : ''}${e.uncertain.length ? ' is-uncertain' : ''}`;
    if (compact) return `<button type="button" class="${cls} compact" data-id="${esc(e.id)}" data-date="${o.date}"><span>${e.start && o.first ? esc(fmtTime(e.start)) + ' ' : ''}${esc(e.title || '—')}</span></button>`;
    const where = [e.location, e.room].filter(Boolean).join(' · ');
    return `<button type="button" class="${cls}" data-id="${esc(e.id)}" data-date="${o.date}">
      <span class="t">${o.first ? esc(e.start ? fmtTime(e.start) : T('allDay')) : '⋯'}${e.end && o.last ? `<small>${esc(fmtTime(e.end))}</small>` : ''}</span>
      <span class="b"><b>${esc(e.title || '—')}</b>${e.status === 'cancelled' ? `<em class="cal-tag cancelled">${esc(T('cancelled'))}</em>` : ''}${conflict ? `<em class="cal-tag conflict">${esc(T('conflict', { t: conflict.title }))}</em>` : ''}
      ${where ? `<small>${esc(where)}</small>` : ''}${e.doc ? `<small class="cal-doclink">▤ ${esc(e.doc.name || T('doc'))}</small>` : ''}</span></button>`;
  }
  _conflictOf(o) {
    if (o.ev.status === 'cancelled' || !o.ev.start) return null;
    for (const x of this.occurrencesOn(o.date)) if (C.overlaps(o, x)) return x.ev;
    return null;
  }

  _renderMonth() {
    const [y, m] = this.cursor.split('-').map(Number);
    const first = `${y}-${String(m).padStart(2, '0')}-01`;
    const start = this._weekStart(first);
    const today = C.todayIn();
    const occ = C.expand(this.events, start, C.addDays(start, 41));
    const byDay = {};
    for (const o of occ) (byDay[o.date] ||= []).push(o);
    const heads = [1, 2, 3, 4, 5, 6, 0].map((w) => `<div class="cal-dh" aria-hidden="true">${esc(DSHORT[L()][w])}</div>`).join('');
    let cells = '';
    for (let i = 0; i < 42; i++) {
      const d = C.addDays(start, i), list = byDay[d] || [], inMonth = +d.slice(5, 7) === m;
      if (i === 35 && !inMonth) break;   // drop a sixth week that lies wholly in the next month
      const shown = list.slice(0, 3).map((o) => this._evButton(o, { compact: true })).join('');
      cells += `<div class="cal-cell${inMonth ? '' : ' out'}${d === today ? ' today' : ''}${d === this.selected ? ' sel' : ''}" data-date="${d}" role="button" tabindex="0" aria-label="${esc(fmtDate(d))}${list.length ? ' · ' + list.length : ''}">
        <span class="n">${esc(L() === 'km' ? num(+d.slice(8)) : +d.slice(8))}</span>${shown}${list.length > 3 ? `<span class="cal-more">${esc(T('more', { n: L() === 'km' ? num(list.length - 3) : list.length - 3 }))}</span>` : ''}</div>`;
    }
    return `<div class="cal-month">${heads}${cells}</div>`;
  }

  _renderWeek() {
    const s = this._weekStart(this.cursor), today = C.todayIn();
    let out = '<div class="cal-week">';
    for (let i = 0; i < 7; i++) {
      const d = C.addDays(s, i), list = this.occurrencesOn(d);
      out += `<section class="cal-wday${d === today ? ' today' : ''}" data-date="${d}"><h4>${esc(fmtDate(d, { year: false }))}</h4>${list.length ? list.map((o) => this._evButton(o)).join('') : `<p class="cal-none">${esc(T('none'))}</p>`}</section>`;
    }
    return out + '</div>';
  }

  _renderDayList(d, big) {
    const list = this.occurrencesOn(d);
    return `<div class="cal-day${big ? ' big' : ''}">${list.length ? list.map((o) => this._evButton(o)).join('') : `<p class="cal-none">${esc(T('none'))}</p>`}</div>`;
  }

  _renderUpcoming(days) {
    const list = this.upcoming(days);
    if (!list.length) return `<p class="cal-none big">${esc(T('noneUpcoming'))}</p>`;
    return this._grouped(list);
  }
  _grouped(list) {
    const today = C.todayIn(), tomorrow = C.addDays(today, 1);
    let out = '', cur = '';
    for (const o of list) {
      if (o.date !== cur) {
        if (cur) out += '</section>';
        cur = o.date;
        out += `<section class="cal-group" data-date="${o.date}"><h4>${o.date === today ? esc(T('today')) + ' · ' : o.date === tomorrow ? esc(T('tomorrow')) + ' · ' : ''}${esc(fmtDate(o.date))}</h4>`;
      }
      out += this._evButton(o);
    }
    return out + '</section>';
  }

  _renderSearch() {
    const q = C.asciiDigits(this.query.trim().toLowerCase());
    const hit = (e) => [e.title, e.location, e.room, e.organizer, e.chair, e.refNo, e.notes, e.instructions, ...(e.agenda || []), ...(e.participants || []), e.doc && e.doc.name]
      .some((v) => v && C.asciiDigits(String(v).toLowerCase()).includes(q));
    const evs = this.events.filter(hit).sort((a, b) => (a.date || '') < (b.date || '') ? 1 : -1);
    if (!evs.length) return `<p class="cal-none big">${esc(T('noResults'))}</p>`;
    const today = C.todayIn();
    const occ = evs.map((ev) => ({ ev, date: ev.date, first: true, last: true, key: ev.id }));
    const up = occ.filter((o) => o.date >= today).reverse(), past = occ.filter((o) => o.date < today);
    return `<p class="cal-count">${esc(T('results', { n: L() === 'km' ? num(evs.length) : evs.length }))}</p>${up.length ? this._grouped(up) : ''}${past.length ? `<h3 class="cal-past">${esc(T('past'))}</h3>` + this._grouped(past) : ''}`;
  }

  // ------------------------------------------------------------------ event details
  showEvent(ev, date) {
    const conflicts = C.conflictsFor(ev, this.events).slice(0, 3);
    const rows = [
      [T('date'), ev.endDate ? `${fmtDate(ev.date)} – ${fmtDate(ev.endDate)}` : fmtDate(date && ev.recur ? date : ev.date)],
      [T('start'), timeRange(ev)],
      [T('location'), [ev.location, ev.room].filter(Boolean).join(' · ')],
      [T('organizer'), ev.organizer], [T('chair'), ev.chair], [T('refNo'), ev.refNo],
      [T('recur'), ev.recur ? T('r_' + ev.recur.freq) + (ev.recur.until ? ' · ' + T('until') + ' ' + fmtDate(ev.recur.until, { weekday: false }) : '') : ''],
      [T('reminders'), (ev.reminders || []).map((m) => T('m' + m) !== 'm' + m ? T('m' + m) : m + "'").join(', ')],
    ].filter(([, v]) => v);
    const list = (title, items) => (items && items.length ? `<h4>${esc(title)}</h4><ul>${items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '');
    const html = `<div class="cal-detail cat-${ev.category}">
      <h2 class="cal-dtitle">${esc(ev.title || '—')}</h2>
      ${ev.status === 'cancelled' ? `<p class="cal-tag cancelled big">${esc(T('cancelled'))}</p>` : ''}
      ${ev.ai ? `<p class="cal-note ai">${esc(T('aiMade'))}</p>` : ''}
      ${ev.uncertain.length ? `<p class="cal-note warn">${esc(T('uncertain', { f: ev.uncertain.map((f) => T(f) || f).join(', ') }))}</p>` : ''}
      ${conflicts.map((c) => `<p class="cal-note warn">${esc(T('conflict', { t: c.with.title }))} · ${esc(fmtDate(c.date, { weekday: false }))}</p>`).join('')}
      <dl class="cal-dl">${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
      ${list(T('participants').replace(/ \(.*\)/, ''), ev.participants)}${list(T('agenda').replace(/ \(.*\)/, ''), ev.agenda)}
      ${ev.instructions ? `<h4>${esc(T('instructions'))}</h4><p class="cal-pre">${esc(ev.instructions)}</p>` : ''}
      ${ev.notes ? `<h4>${esc(T('notes'))}</h4><p class="cal-pre">${esc(ev.notes)}</p>` : ''}
      ${ev.source && ev.source.quote ? `<h4>${esc(T('fromDoc'))}${ev.source.page ? ' · ' + (L() === 'km' ? 'ទំព័រ ' + num(ev.source.page) : 'page ' + ev.source.page) : ''}</h4><blockquote class="cal-quote">${esc(ev.source.quote)}</blockquote>` : ''}
      ${ev.history.length ? `<details class="cal-hist"><summary>${esc(T('history'))}</summary><ul>${ev.history.map((h) => `<li>${esc(new Date(h.at).toLocaleString(L() === 'km' ? 'km-KH' : 'en-GB'))} — ${esc(T(h.k, { d: h.a ? fmtDate(h.a.date, { weekday: false }) + (h.a.start ? ' ' + fmtTime(h.a.start) : '') : '' }))}</li>`).join('')}</ul></details>` : ''}
      <div class="cal-actions">
        ${ev.doc ? `<button type="button" class="btn-primary" data-a="doc">▤ ${esc(T('openDoc'))}</button>` : ''}
        <button type="button" class="btn-secondary" data-a="edit">${esc(T('edit'))}</button>
        <button type="button" class="btn-secondary" data-a="ics">${esc(T('exportOne'))}</button>
        ${ev.status === 'cancelled' ? `<button type="button" class="btn-secondary" data-a="restore">${esc(T('restore'))}</button>` : `<button type="button" class="btn-secondary" data-a="cancel">${esc(T('cancelEv'))}</button>`}
        <button type="button" class="btn-danger-soft" data-a="delete">${esc(T('del'))}</button>
      </div></div>`;
    this._openSheet(html, async (a) => {
      if (a === 'doc') { this._closeSheet(); this.close(); this.c.openDoc(ev.doc.id, ev.source && ev.source.page ? ev.source.page - 1 : ev.doc.page); }
      else if (a === 'edit') this.edit(ev);
      else if (a === 'ics') this.exportICS([ev], ev.title);
      else if (a === 'cancel') { const r = await this.c.dialog({ title: ev.title, html: `<p>${esc(T('cancelConfirm'))}</p>`, ok: T('cancelEv'), danger: true }); if (r.ok) { const n = this.upsert({ ...ev, status: 'cancelled' }, 'h_cancelled'); this.showEvent(n, date); } }
      else if (a === 'restore') { const n = this.upsert({ ...ev, status: 'scheduled' }, 'h_restored'); this.showEvent(n, date); }
      else if (a === 'delete') { const r = await this.c.dialog({ title: ev.title, html: `<p>${esc(T('delConfirm'))}</p>`, ok: T('del'), danger: true }); if (r.ok) { this.remove(ev.id); this._closeSheet(); this.c.toast(T('deleted')); } }
    });
  }

  // ------------------------------------------------------------------ editor
  edit(ev = null, preset = {}) {
    if (!this.ready) { this.open(); return; }
    const e = ev ? { ...ev } : C.normalizeEvent({ date: this.selected || C.todayIn(), start: '08:00', end: '09:00', ...preset });
    const opt = (v, cur, label) => `<option value="${v}"${String(v) === String(cur) ? ' selected' : ''}>${esc(label)}</option>`;
    const remSel = [0, 15, 30, 60, 1440];
    const html = `<form class="cal-form" id="cal-form" novalidate><div class="cal-fields sheet-scroll">
      <h2>${esc(T(ev ? 'editEvent' : 'newEvent'))}</h2>
      <label class="full">${esc(T('title'))}<input name="title" required maxlength="300" value="${esc(e.title)}" autocomplete="off"></label>
      <label>${esc(T('date'))}<input type="date" name="date" required value="${esc(e.date || '')}"></label>
      <label>${esc(T('endDate'))}<input type="date" name="endDate" value="${esc(e.endDate || '')}"></label>
      <label>${esc(T('start'))}<input type="time" name="start" value="${esc(e.start || '')}"></label>
      <label>${esc(T('end'))}<input type="time" name="end" value="${esc(e.end || '')}"></label>
      <label>${esc(T('location'))}<input name="location" maxlength="500" value="${esc(e.location)}"></label>
      <label>${esc(T('room'))}<input name="room" maxlength="200" value="${esc(e.room)}"></label>
      <label>${esc(T('organizer'))}<input name="organizer" maxlength="300" value="${esc(e.organizer)}"></label>
      <label>${esc(T('chair'))}<input name="chair" maxlength="300" value="${esc(e.chair)}"></label>
      <label>${esc(T('refNo'))}<input name="refNo" maxlength="120" value="${esc(e.refNo)}"></label>
      <label>${esc(T('category'))}<select name="category">${['meeting', 'event', 'personal', 'deadline'].map((c) => opt(c, e.category, T('cat_' + c))).join('')}</select></label>
      <label>${esc(T('recur'))}<select name="recur">${opt('', e.recur ? e.recur.freq : '', T('r_none'))}${['daily', 'weekly', 'monthly', 'yearly'].map((f) => opt(f, e.recur ? e.recur.freq : '', T('r_' + f))).join('')}</select></label>
      <label>${esc(T('until'))}<input type="date" name="until" value="${esc(e.recur && e.recur.until ? e.recur.until : '')}"></label>
      <fieldset class="full cal-rem"><legend>${esc(T('reminders'))}</legend>${remSel.map((m) => `<label class="chk"><input type="checkbox" name="rem" value="${m}"${(e.reminders || []).includes(m) ? ' checked' : ''}> ${esc(T('m' + m))}</label>`).join('')}</fieldset>
      <label class="full">${esc(T('participants'))}<textarea name="participants" rows="2">${esc((e.participants || []).join('\n'))}</textarea></label>
      <label class="full">${esc(T('agenda'))}<textarea name="agenda" rows="3">${esc((e.agenda || []).join('\n'))}</textarea></label>
      <label class="full">${esc(T('instructions'))}<textarea name="instructions" rows="2">${esc(e.instructions)}</textarea></label>
      <label class="full">${esc(T('notes'))}<textarea name="notes" rows="2">${esc(e.notes)}</textarea></label>
      </div>
      <p class="cal-err" id="cal-err" role="alert"></p>
      <div class="cal-actions"><button type="button" class="btn-secondary" data-a="close">${esc(T('close'))}</button><button type="submit" class="btn-primary">${esc(T('save'))}</button></div>
    </form>`;
    this._openSheet(html, (a) => { if (a === 'close') { if (ev) this.showEvent(this.get(ev.id) || ev, ev.date); else this._closeSheet(); } });
    const f = $('cal-form');
    setTimeout(() => { if (!ev) f.title.focus(); }, 60);
    f.addEventListener('submit', (x) => {
      x.preventDefault();
      const lines = (s) => s.split('\n').map((v) => v.trim()).filter(Boolean);
      const v = {
        ...e, title: f.title.value.trim(), date: f.date.value, endDate: f.endDate.value || null, start: f.start.value || null, end: f.end.value || null,
        location: f.location.value, room: f.room.value, organizer: f.organizer.value, chair: f.chair.value, refNo: f.refNo.value, category: f.category.value,
        recur: f.recur.value ? { freq: f.recur.value, interval: 1, until: f.until.value || null } : null,
        reminders: [...f.querySelectorAll('input[name=rem]:checked')].map((i) => +i.value),
        participants: lines(f.participants.value), agenda: lines(f.agenda.value), instructions: f.instructions.value, notes: f.notes.value,
        // fields the user has now checked are no longer "uncertain"
        uncertain: (e.uncertain || []).filter((k) => String(f[k] ? f[k].value : '') === String(e[k] || '')),
      };
      const err = !v.title ? T('needTitle') : !C.isYMD(v.date) ? T('needDate') : (v.start && v.end && !v.endDate && v.end < v.start) ? T('endBeforeStart') : '';
      if (err) { $('cal-err').textContent = err; return; }
      let hist = null, arg = null;
      if (ev && (ev.date !== v.date || ev.start !== v.start)) { hist = 'h_rescheduled'; arg = { date: ev.date, start: ev.start }; }
      const saved = this.upsert(v, hist, arg);
      this.selected = saved.date; this.cursor = saved.date;
      this.c.toast(T('saved'));
      this.showEvent(saved, saved.date);
    });
  }

  // ------------------------------------------------------------------ sheet plumbing
  _openSheet(html, onAction) {
    $('cal-sheet-body').innerHTML = html;
    $('cal-sheet').hidden = false;
    this._sheetAction = onAction;
    $('cal-sheet-body').scrollTop = 0;
  }
  _closeSheet() { if ($('cal-sheet')) $('cal-sheet').hidden = true; this._sheetAction = null; }

  // ------------------------------------------------------------------ export
  exportICS(events, name = 'ChandyDocument') {
    const ics = C.toICS(events, { name });
    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    // plain ASCII file name: some browsers replace a Khmer name with "download" (and then drop the .ics)
    a.download = events.length === 1 && events[0].date ? `ChandyDocument-${events[0].date}${events[0].start ? '-' + events[0].start.replace(':', '') : ''}.ics` : 'ChandyDocument-calendar.ics';
    a.rel = 'noopener'; a.style.display = 'none';
    document.body.appendChild(a); a.click();
    // keep the link until the browser has read the file name (some browsers name it "download" otherwise)
    setTimeout(() => { a.remove(); URL.revokeObjectURL(a.href); }, 4000);
  }

  async menu() {
    const items = [['ics', T('exportAll')]];
    const perm = typeof Notification !== 'undefined' ? Notification.permission : 'unsupported';
    if (perm === 'default') items.push(['notif', T('notifOn')]);
    items.push(['titles', (this.prefs.notifTitles ? '☑ ' : '☐ ') + T('notifTitles')]);
    const k = await this.c.actionSheet(T('menu'), items, T('remindHelp') + (perm === 'denied' || perm === 'unsupported' ? ' ' + T('notifBlocked') : perm === 'granted' ? ' ' + T('notifOnDone') + '.' : ''));
    if (k === 'ics') { const evs = [...new Map(this.upcoming(365).map((o) => [o.ev.id, o.ev])).values()]; if (evs.length) this.exportICS(evs); else this.c.toast(T('noneUpcoming')); }
    else if (k === 'notif') { try { const r = await Notification.requestPermission(); this.c.toast(T(r === 'granted' ? 'notifOnDone' : 'notifBlocked'), 5000); } catch (_) { this.c.toast(T('notifBlocked'), 5000); } }
    else if (k === 'titles') { this.prefs.notifTitles = !this.prefs.notifTitles; this._dirty(); }
  }

  // ------------------------------------------------------------------ reminders
  start() {
    clearInterval(this._tick);
    this._tick = setInterval(() => this.checkReminders(), 30000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) this.checkReminders(); });
  }
  checkReminders(now = Date.now()) {
    if (!this.loaded || !this.ready) { this.lastCheck = now; return; }
    const due = C.dueReminders(this.events, this.fired, this.lastCheck - 1, now);
    this.lastCheck = now;
    if (!due.length) return;
    for (const d of due) this.fired[d.key] = now;
    // forget fired keys older than 10 days
    for (const [k, v] of Object.entries(this.fired)) if (now - v > 10 * 86400000) delete this.fired[k];
    if (this.c.library) this.c.library.markCalDirty();
    for (const d of due) this._notify(d);
  }
  _notify(d) {
    const e = d.occ.ev;
    const when = d.minutesBefore === 0 ? T('startsNow') : d.minutesBefore < 120 ? T('inMin', { n: L() === 'km' ? num(d.minutesBefore) : d.minutesBefore }) : fmtDate(d.occ.date, { year: false }) + ' ' + fmtTime(e.start);
    this.alerts.push({ id: e.id, date: d.occ.date, title: e.title, when, time: e.start });
    this._showAlert();
    try {
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        const body = this.prefs.notifTitles ? `${e.title} — ${when}` : T('privateNotif', { t: fmtTime(e.start) || fmtDate(d.occ.date, { year: false }) });
        const opts = { body, tag: d.key, icon: 'assets/icons/icon-192.png', badge: 'assets/icons/icon-192.png', data: { eventId: e.id, date: d.occ.date } };
        if (navigator.serviceWorker && navigator.serviceWorker.controller) navigator.serviceWorker.ready.then((r) => r.showNotification('ChandyDocument', opts)).catch(() => {});
        else new Notification('ChandyDocument', opts);
      }
    } catch (_) { /* the in-app banner is enough */ }
  }
  _showAlert() {
    const a = this.alerts[0];
    if (!a) { this._hideAlert(); return; }
    $('cal-alert-title').textContent = T('soon');
    $('cal-alert-text').textContent = `${a.title} — ${a.when}`;
    $('cal-alert-open').textContent = T('open'); $('cal-alert-ok').textContent = T('dismiss');
    $('cal-alert').hidden = false;
  }
  _hideAlert() { if ($('cal-alert')) $('cal-alert').hidden = true; this.alerts = []; }

  // ------------------------------------------------------------------ home dashboard widgets
  /** Today's schedule and the next meetings, for the home screen. */
  homeLists() {
    const today = C.todayIn();
    const todays = this.upcoming(0, today).filter((o) => o.date === today);
    const allToday = this.occurrencesOn(today).filter((o) => o.ev.status !== 'cancelled');
    const later = this.upcoming(14, C.addDays(today, 1)).filter((o) => o.first).slice(0, 4);
    return { today, todays, allToday, later };
  }
  renderHome(todayEl, laterEl) {
    if (!todayEl || !laterEl) return;
    const { allToday, later } = this.homeLists();
    const nowM = C.minutes(C.nowHMIn());
    const row = (o, showDate) => {
      const e = o.ev, live = !showDate && e.start && C.minutes(e.start) <= nowM && (C.minutes(e.end) ?? C.minutes(e.start) + 60) > nowM;
      if (showDate) return `<button type="button" class="hs-ev dated cat-${e.category}" data-id="${esc(e.id)}" data-date="${o.date}">
        <span class="d">${esc(fmtDate(o.date, { year: false }))} · ${esc(timeRange(e))}</span>
        <b>${esc(e.title || '—')}</b>${[e.location, e.room].filter(Boolean).length ? `<small>${esc([e.location, e.room].filter(Boolean).join(' · '))}</small>` : ''}${e.doc ? `<small class="cal-doclink">▤ ${esc(e.doc.name || T('doc'))}</small>` : ''}</button>`;
      return `<button type="button" class="hs-ev cat-${e.category}${live ? ' live' : ''}" data-id="${esc(e.id)}" data-date="${o.date}">
        <span class="t">${esc(e.start ? fmtTime(e.start) : T('allDay')) + (e.end ? '<small>' + esc(fmtTime(e.end)) + '</small>' : '')}</span>
        <span class="b"><b>${esc(e.title || '—')}</b>${[e.location, e.room].filter(Boolean).length ? `<small>${esc([e.location, e.room].filter(Boolean).join(' · '))}</small>` : ''}${live ? `<em class="cal-tag live">${esc(T('now'))}</em>` : ''}${e.doc ? `<small class="cal-doclink">▤ ${esc(e.doc.name || T('doc'))}</small>` : ''}</span></button>`;
    };
    todayEl.innerHTML = allToday.length ? allToday.map((o) => row(o, false)).join('') : `<p class="cal-none">${esc(T('none'))}</p>`;
    laterEl.innerHTML = later.length ? later.map((o) => row(o, true)).join('') : `<p class="cal-none">${esc(T('noneUpcoming'))}</p>`;
  }

  // ------------------------------------------------------------------ events of the static markup
  _bind() {
    const on = (id, ev, fn) => { const el = $(id); if (el) el.addEventListener(ev, fn); };
    on('cal-mode', 'click', (e) => { const b = e.target.closest('button[data-v]'); if (!b) return; this.view = b.dataset.v; this.query = ''; $('cal-search').value = ''; if (this.view === 'day') this.cursor = this.selected; this.render(); });
    on('cal-today', 'click', () => { this.cursor = this.selected = C.todayIn(); this.render(); });
    const step = (k) => {
      if (this.view === 'month') this.cursor = C.addMonths(this.cursor.slice(0, 8) + '01', k);
      else if (this.view === 'week') this.cursor = C.addDays(this.cursor, 7 * k);
      else if (this.view === 'day') this.selected = this.cursor = C.addDays(this.selected, k);
      this.render();
    };
    on('cal-prev', 'click', () => step(-1));
    on('cal-next', 'click', () => step(1));
    on('cal-search', 'input', (e) => { this.query = e.target.value; this.render(); });
    on('cal-add', 'click', () => this.edit());
    on('cal-scan', 'click', () => this.c.scanSchedule());
    on('cal-menu', 'click', () => this.menu());
    on('cal-enable', 'click', async () => { if (await this.c.library.enable()) this.render(); });
    const pick = (e) => {
      const b = e.target.closest('.cal-ev, .hs-ev');
      if (b) { const ev = this.get(b.dataset.id); if (ev) { if (!this.isOpen && b.classList.contains('hs-ev')) this.open({ date: b.dataset.date }); this.showEvent(ev, b.dataset.date); } return true; }
      return false;
    };
    on('cal-body', 'click', (e) => {
      if (pick(e)) return;
      const cell = e.target.closest('.cal-cell, .cal-wday');
      if (cell) {
        this.selected = cell.dataset.date;
        if (window.innerWidth < 1000 || this.view === 'week') { this.view = 'day'; this.cursor = this.selected; }
        this.render();
      }
    });
    on('cal-body', 'keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.classList.contains('cal-cell')) { e.preventDefault(); e.target.click(); } });
    on('cal-side', 'click', pick);
    on('home-today', 'click', pick);
    on('home-later', 'click', pick);
    on('cal-sheet', 'click', (e) => {
      if (e.target.id === 'cal-sheet') { this._closeSheet(); return; }
      const b = e.target.closest('[data-a]');
      if (b && this._sheetAction) this._sheetAction(b.dataset.a);
    });
    on('cal-sheet-close', 'click', () => this._closeSheet());
    on('cal-alert-ok', 'click', () => { this.alerts.shift(); this._showAlert(); });
    on('cal-alert-open', 'click', () => { const a = this.alerts.shift(); this._showAlert(); if (a) this.c.showEventFromAlert(a.id, a.date); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('cal-sheet') && !$('cal-sheet').hidden) this._closeSheet(); });
  }
}
