// ChandyDocument v2.0 — reading a meeting letter / agenda / schedule into the calendar.
// 1. the user scans or opens a document; 2. its pages go to api/schedule.php (Claude) on the user's request;
// 3. the extracted meetings are shown for a quick check (uncertain values highlighted, source passage shown,
//    duplicates / reschedules / cancellations recognised); 4. confirmed meetings are added to the calendar,
//    each linked to the document, which is kept in the encrypted library.
// Nothing invented: a value the AI did not find stays empty; dates/times not found in the quoted passage are
// marked uncertain; an event without a date cannot be added until the user enters one.
import { getLang, num } from './i18n.js';
import * as C from './calcore.js';
import { fmtDate, fmtTime } from './calendar.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const S = {
  km: {
    reading: 'កំពុងអានកាលវិភាគពីឯកសារ…', readingNote: 'ទំព័រត្រូវបានផ្ញើទៅ Claude ដើម្បីអាន។ មិនមានអ្វីត្រូវបានរក្សាទុកនៅម៉ាស៊ីនមេទេ។', cancel: 'បោះបង់',
    reviewTitle: 'ពិនិត្យកាលវិភាគដែល AI រកឃើញ', reviewNote: 'AI អាចខុស — សូមពិនិត្យជាមួយឯកសារដើម មុនបញ្ចូលទៅប្រតិទិន។', allClear: 'ព័ត៌មានច្បាស់លាស់ — ពិនិត្យរួច ចុច «បញ្ចូលទៅប្រតិទិន»។',
    none: 'រកមិនឃើញការប្រជុំ ឬកាលវិភាគក្នុងឯកសារនេះទេ។', addManual: 'បន្ថែមដោយដៃ', close: 'បិទ', retry: 'ព្យាយាមម្តងទៀត',
    addN: 'បញ្ចូលទៅប្រតិទិន ({n})', added: 'បានបញ្ចូល {n} ទៅប្រតិទិន', openCal: 'បើកប្រតិទិន', done: 'រួចរាល់',
    title: 'ចំណងជើង', date: 'កាលបរិច្ឆេទ', start: 'ម៉ោងចាប់ផ្តើម', end: 'ម៉ោងបញ្ចប់', location: 'ទីកន្លែង', room: 'បន្ទប់ប្រជុំ', more: 'ព័ត៌មានបន្ថែម',
    organizer: 'អង្គភាពរៀបចំ', chair: 'អធិបតីភាព', chairSig: 'អធិបតីភាពដូចគ្នានឹងអ្នកចុះហត្ថលេខាលើលិខិត — សូមពិនិត្យថាមិនច្រឡំ', chairPart: 'អធិបតីភាពដូចគ្នានឹងអ្នកដែលត្រូវបានអញ្ជើញ — សូមពិនិត្យថាមិនច្រឡំ', chairText: 'អធិបតីភាពត្រូវបានយកពីអត្ថបទក្នុងឯកសារ — សូមពិនិត្យ', refNo: 'លេខលិខិត', participants: 'អ្នកចូលរួម', agenda: 'របៀបវារៈ', instructions: 'ការណែនាំ', contact: 'ទំនាក់ទំនង',
    uncertain: 'មិនច្បាស់ — សូមពិនិត្យ', missingDate: 'AI រកមិនឃើញកាលបរិច្ឆេទ — សូមបញ្ចូល', fromDoc: 'ពីឯកសារ', showPage: 'មើលក្នុងឯកសារ', page: 'ទំព័រ {n}',
    k_new: 'ថ្មី', k_duplicate: 'មានក្នុងប្រតិទិនរួចហើយ', k_update: 'មានរួចហើយ — បន្ថែមព័ត៌មានថ្មី', k_reschedule: 'ផ្លាស់ប្តូរការប្រជុំមានស្រាប់', k_cancellation: 'លុបចោលការប្រជុំមានស្រាប់',
    dressCode: 'សម្លៀកបំពាក់', letterDate: 'កាលបរិច្ឆេទនេះដូចថ្ងៃចេញលិខិត — សូមពិនិត្យថាជាថ្ងៃប្រជុំពិតប្រាកដ', wdMismatch: 'លិខិតសរសេរ «ថ្ងៃ{w}» ប៉ុន្តែ {d} ជាថ្ងៃ{r} — សូមពិនិត្យ',
    reschedFrom: 'ផ្លាស់ពី {d}', reschedUpdate: 'ធ្វើបច្ចុប្បន្នភាពការប្រជុំមានស្រាប់', reschedNew: 'បន្ថែមជាការប្រជុំថ្មី',
    cancelMatch: 'សម្គាល់ «{t}» ថាបានលុបចោល', cancelNoMatch: 'លិខិតនេះលុបចោលការប្រជុំមួយ ប៉ុន្តែការប្រជុំនោះមិនមានក្នុងប្រតិទិនទេ។',
    conflict: 'ជាន់ម៉ោងជាមួយ «{t}»', rsvp: 'ផ្តល់ព័ត៌មានការចូលរួម', rsvpItem: 'បន្ថែមការរំលឹក «ផ្តល់ព័ត៌មានការចូលរួម» នៅ{d}', rsvpTitle: 'ផ្តល់ព័ត៌មានការចូលរួម — {t}',
    needDate: 'សូមបញ្ចូលកាលបរិច្ឆេទសម្រាប់ការប្រជុំដែលបានជ្រើស', needTitle: 'សូមបញ្ចូលចំណងជើង', needLib: 'ដើម្បីរក្សាទុកការប្រជុំ និងភ្ជាប់ឯកសារ សូមបើកការរក្សាទុកក្នុងឯកសារនេះ (អ៊ិនគ្រីប)។',
    noDoc: 'សូមបើកឯកសារជាមុនសិន', tooMany: 'ឯកសារមាន {n} ទំព័រ។ AI អាន {k} ទំព័រដំបូង។', model: 'អានដោយ {m}',
  },
  en: {
    reading: 'Reading the schedule from the document…', readingNote: 'The pages are sent to Claude to be read. Nothing is stored on the server.', cancel: 'Cancel',
    reviewTitle: 'Check the meetings the AI found', reviewNote: 'The AI can be wrong — please check against the original before adding.', allClear: 'Everything is clearly printed — check, then tap "Add to calendar".',
    none: 'No meeting or schedule was found in this document.', addManual: 'Add manually', close: 'Close', retry: 'Try again',
    addN: 'Add to calendar ({n})', added: '{n} added to the calendar', openCal: 'Open calendar', done: 'Done',
    title: 'Title', date: 'Date', start: 'Start time', end: 'End time', location: 'Location', room: 'Meeting room', more: 'More details',
    organizer: 'Organiser', chair: 'Presiding (អធិបតីភាព)', chairSig: 'The presiding official is the same as the person who signed the letter — please check they are not mixed up', chairPart: 'The presiding official is the same as an invited person — please check they are not mixed up', chairText: 'The presiding official was taken from the document\'s text — please check', refNo: 'Reference number', participants: 'Participants', agenda: 'Agenda', instructions: 'Instructions', contact: 'Contact',
    uncertain: 'Uncertain — please check', missingDate: 'The AI found no date — please enter it', fromDoc: 'From the document', showPage: 'Show in document', page: 'page {n}',
    k_new: 'New', k_duplicate: 'Already in the calendar', k_update: 'Already there — adds new details', k_reschedule: 'Changes an existing meeting', k_cancellation: 'Cancels an existing meeting',
    dressCode: 'Dress code', letterDate: 'This is the same as the letter\'s issue date — please check it is really the meeting day', wdMismatch: 'The letter says "{w}" but {d} is a {r} — please check',
    reschedFrom: 'Moved from {d}', reschedUpdate: 'Update the existing meeting', reschedNew: 'Add as a new meeting',
    cancelMatch: 'Mark "{t}" as cancelled', cancelNoMatch: 'This letter cancels a meeting that is not in the calendar.',
    conflict: 'Overlaps with "{t}"', rsvp: 'Confirm attendance', rsvpItem: 'Add a reminder "confirm attendance" on {d}', rsvpTitle: 'Confirm attendance — {t}',
    needDate: 'Please enter a date for the selected meetings', needTitle: 'Please enter a title', needLib: 'To keep meetings and link the document, please switch on saving on this device (encrypted).',
    noDoc: 'Please open a document first', tooMany: 'The document has {n} pages. The AI reads the first {k}.', model: 'Read by {m}',
  },
};
const L = () => (getLang() === 'en' ? 'en' : 'km');
const T = (k, v) => { let s = S[L()][k] ?? S.km[k] ?? k; if (v) for (const [a, b] of Object.entries(v)) s = s.replace('{' + a + '}', b); return s; };
const N = (n) => (L() === 'km' ? num(n) : String(n));
const FIELD = { start_time: 'start', end_time: 'end', end_date: 'endDate', date: 'date', title: 'title', location: 'location', room: 'room', organizer: 'organizer', chair: 'chair' };
const MAX_PAGES = 8;
const WD = { km: ['អាទិត្យ', 'ច័ន្ទ', 'អង្គារ', 'ពុធ', 'ព្រហស្បតិ៍', 'សុក្រ', 'សៅរ៍'], en: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] };

export class ScheduleReader {
  /**
   * @param {object} c {viewer, getModel(i), postJson, calendar, library, dialog, toast, state, ensureSaved():Promise<string|null>,
   *                    errText(code), goToPage(i)}
   */
  constructor(c) { this.c = c; this.busy = false; this.items = []; }

  /** Collect what the AI needs from the open document: page images (PDF, scans, photos) or exact text (Word…). */
  async _pages() {
    const { viewer, getModel } = this.c;
    const n = Math.min(viewer.pages.length, MAX_PAGES), pages = [];
    for (let i = 0; i < n; i++) {
      const p = { page: i + 1 };
      const m = await getModel(i).catch(() => null);
      if (viewer.kind === 'html') p.text = (m && m.fullText ? m.fullText : '').slice(0, 20000);
      else {
        p.image = await viewer.renderRegion(i, { x0: 0, y0: 0, x1: 1, y1: 1 }, { maxSide: 1600, minWidth: 0, targetPtScale: 2, quality: 0.82 });
        if (m && m.reliable && m.fullText && m.fullText.trim().length > 40) p.text = m.fullText.slice(0, 8000);
      }
      if (p.image || (p.text && p.text.trim())) pages.push(p);
    }
    return { pages, total: viewer.pages.length };
  }

  async read() {
    const { state, calendar } = this.c;
    if (!state.doc) { this.c.toast(T('noDoc')); return; }
    if (this.busy) return;
    this.busy = true;
    const token = (this.token = {});
    calendar._openSheet(`<div class="sr-busy"><span class="spinner"></span><h2>${esc(T('reading'))}</h2><p class="muted">${esc(T('readingNote'))}</p>
      <div class="cal-actions"><button type="button" class="btn-secondary" data-a="close">${esc(T('cancel'))}</button></div></div>`, (a) => { if (a === 'close') { this.token = null; calendar._closeSheet(); } });
    try {
      const { pages, total } = await this._pages();
      if (this.token !== token) return;
      if (!pages.length) { this._none(); return; }
      const res = await this.c.postJson('api/schedule.php', { pages, docName: (state.doc.title || state.doc.name || '').slice(0, 300), today: C.todayIn() });
      if (this.token !== token) return;
      this.review(res, { total, read: pages.length });
    } catch (err) {
      if (this.token !== token) return;
      const msg = this.c.errText(err && err.code);
      calendar._openSheet(`<div class="sr-busy"><h2>${esc(T('reviewTitle'))}</h2><p class="cal-note warn">${esc(msg)}</p>
        <div class="cal-actions"><button type="button" class="btn-secondary" data-a="close">${esc(T('close'))}</button><button type="button" class="btn-primary" data-a="retry">${esc(T('retry'))}</button></div></div>`,
      (a) => { if (a === 'close') calendar._closeSheet(); else if (a === 'retry') { this.busy = false; this.read(); } });
    } finally { this.busy = false; }
  }

  _none() {
    const { calendar, state } = this.c;
    calendar._openSheet(`<div class="sr-busy"><h2>${esc(T('reviewTitle'))}</h2><p class="cal-none big">${esc(T('none'))}</p>
      <div class="cal-actions"><button type="button" class="btn-secondary" data-a="close">${esc(T('close'))}</button><button type="button" class="btn-primary" data-a="manual">${esc(T('addManual'))}</button></div></div>`,
    async (a) => {
      if (a === 'close') calendar._closeSheet();
      else if (a === 'manual') { const id = await this.c.ensureSaved(); calendar.edit(null, id ? { doc: { id, name: state.doc.title || state.doc.name } } : {}); }
    });
  }

  /** Turn the server's answer into reviewable items with relation to the calendar. */
  prepare(res) {
    const cal = this.c.calendar, existing = cal.events;
    const items = [];
    for (const e of res.events || []) {
      const quote = e.source_quote || '';
      const unc = new Set((e.uncertain_fields || []).map((f) => FIELD[f]).filter(Boolean));
      if (!e.date) unc.add('date');
      if (e.date && !C.supportedBySource('date', e.date, quote + ' ' + (e.date_text || ''))) unc.add('date');
      if (e.start_time && !C.supportedBySource('time', e.start_time, quote + ' ' + (e.time_text || ''))) unc.add('start');
      if (e.end_time && !C.supportedBySource('time', e.end_time, quote + ' ' + (e.time_text || ''))) unc.add('end');
      if (e.confidence === 'low' && !unc.size) unc.add('title');
      const warns = [];
      if (e.date_is_letter_date) { unc.add('date'); warns.push(T('letterDate')); }
      // v3.3: presiding official mixed up with the signatory or an invitee, or taken from the text layer
      if (e.chair_warning === 'signatory') { unc.add('chair'); warns.push(T('chairSig')); }
      else if (e.chair_warning === 'participant') { unc.add('chair'); warns.push(T('chairPart')); }
      else if (e.chair_warning === 'from_text') { unc.add('chair'); warns.push(T('chairText')); }
      // a printed weekday that does not match the date (a misread digit, or a mistake in the letter)
      const wd = e.date ? C.weekdayIn(e.date_text || '') : -1;
      if (wd >= 0 && wd !== C.weekday(e.date)) {
        unc.add('date');
        warns.push(T('wdMismatch', { w: WD[L()][wd], d: fmtDate(e.date, { weekday: false }), r: WD[L()][C.weekday(e.date)] }));
      }
      const instr = [e.instructions, e.rsvp_text, e.contact && (T('contact') + ': ' + e.contact)].filter(Boolean).join('\n');
      const cand = C.normalizeEvent({
        title: e.title, date: e.date || null, endDate: e.end_date || null, start: e.start_time || null, end: e.end_time || null,
        tz: res.timezone || C.DEFAULT_TZ, location: e.location, room: e.room, organizer: e.organizer || res.organizer, chair: e.chair || '', chairName: e.chair_name || '', chairTitle: e.chair_position || '',
        participants: e.participants, agenda: e.agenda, instructions: instr, refNo: e.ref_no || res.document_ref, dressCode: e.dress_code || '',
        status: e.status === 'cancelled' ? 'cancelled' : 'scheduled', category: 'meeting', ai: true,
        source: { quote, page: e.source_page || null }, uncertain: [...unc], reminders: cal.defaultReminders ? cal.defaultReminders() : [1440, 60, 30],
      });
      // how it relates to what is already in the calendar
      let rel = { kind: 'new' };
      if (e.status === 'rescheduled' && (e.previous_date || cand.refNo)) {
        const probe = { ...cand, date: e.previous_date || cand.date, start: e.previous_start_time || cand.start, status: 'scheduled' };
        const r = C.relate(probe, existing);
        if (r.match && (r.kind === 'duplicate' || r.kind === 'update' || r.kind === 'reschedule')) rel = { kind: 'reschedule', match: r.match, from: { date: r.match.date, start: r.match.start } };
      }
      if (rel.kind === 'new') rel = C.relate(cand, existing);
      const conflicts = cand.status === 'cancelled' ? [] : C.conflictsFor(cand, existing.filter((x) => !rel.match || x.id !== rel.match.id));
      const selected = rel.kind === 'duplicate' ? false : rel.kind === 'cancellation' ? true : (cand.status === 'cancelled' ? false : true);
      items.push({ cand, rel, conflicts, selected, warns, confidence: e.confidence, mode: 'update', rsvp: e.rsvp_date ? { date: e.rsvp_date, text: e.rsvp_text, on: true } : null });
    }
    return items;
  }

  review(res, info = {}) {
    if (!res || !res.is_schedule || !(res.events || []).length) { this._none(); return; }
    this.res = res;
    this.items = this.prepare(res);
    this._render(info);
  }

  _render(info) {
    const cal = this.c.calendar;
    const allClear = this.items.every((it) => it.confidence === 'high' && !it.cand.uncertain.length && !it.conflicts.length && !(it.warns || []).length && it.rel.kind === 'new');
    const inp = (it, i, k, type = 'text') => {
      const unc = it.cand.uncertain.includes(k);
      const v = it.cand[k] || '';
      return `<label class="sr-f${unc ? ' uncertain' : ''}${k === 'title' || k === 'chair' ? ' full' : ''}">${esc(T(k))}${unc ? ` <em>${esc(k === 'date' && !v ? T('missingDate') : T('uncertain'))}</em>` : ''}
        <input data-i="${i}" data-k="${k}" type="${type}" value="${esc(v)}"${k === 'title' || k === 'chair' ? ' maxlength="300" dir="auto"' : ''}>${k === 'date' || k === 'start' ? `<small class="sr-hint" data-hint="${k}">${esc(k === 'date' ? fmtDate(v) : fmtTime(v))}</small>` : ''}</label>`;
    };
    const cards = this.items.map((it, i) => {
      const c = it.cand, r = it.rel, m = r.match;
      let relHtml = `<span class="sr-kind k-${r.kind}">${esc(T('k_' + r.kind))}</span>`;
      if (r.kind === 'reschedule' && m) relHtml += `<p class="sr-rel">«${esc(m.title)}» — ${esc(T('reschedFrom', { d: fmtDate(r.from.date, { weekday: false }) + (r.from.start ? ' ' + fmtTime(r.from.start) : '') }))}</p>
        <div class="sr-choice"><label><input type="radio" name="rm${i}" data-i="${i}" data-mode="update"${it.mode === 'update' ? ' checked' : ''}> ${esc(T('reschedUpdate'))}</label><label><input type="radio" name="rm${i}" data-i="${i}" data-mode="new"${it.mode === 'new' ? ' checked' : ''}> ${esc(T('reschedNew'))}</label></div>`;
      if (r.kind === 'cancellation' && m) relHtml += `<p class="sr-rel">${esc(T('cancelMatch', { t: m.title }))} · ${esc(fmtDate(m.date, { weekday: false }))}${m.start ? ' ' + esc(fmtTime(m.start)) : ''}</p>`;
      if (c.status === 'cancelled' && !m) relHtml += `<p class="sr-rel">${esc(T('cancelNoMatch'))}</p>`;
      if ((r.kind === 'duplicate' || r.kind === 'update') && m) relHtml += `<p class="sr-rel">«${esc(m.title)}» · ${esc(fmtDate(m.date, { weekday: false }))}${m.start ? ' ' + esc(fmtTime(m.start)) : ''}</p>`;
      const details = [['organizer', c.organizer], ['refNo', c.refNo], ['participants', c.participants.join(' · ')], ['agenda', c.agenda.join(' · ')], ['instructions', c.instructions]].filter(([, v]) => v);
      const disabled = c.status === 'cancelled' && !m;
      return `<article class="sr-card${it.selected ? ' on' : ''}" data-i="${i}">
        <label class="sr-pick"><input type="checkbox" data-i="${i}" data-pick${it.selected ? ' checked' : ''}${disabled ? ' disabled' : ''}> ${relHtml}</label>
        ${c.status === 'cancelled' ? '' : `<div class="sr-fields">${inp(it, i, 'title')}${inp(it, i, 'date', 'date')}${inp(it, i, 'start', 'time')}${inp(it, i, 'end', 'time')}${inp(it, i, 'location')}${inp(it, i, 'room')}${inp(it, i, 'chair')}${c.dressCode ? inp(it, i, 'dressCode') : ''}</div>`}
        ${(it.warns || []).map((w) => `<p class="cal-note warn sr-check">${esc(w)}</p>`).join('')}
        ${it.conflicts.slice(0, 2).map((x) => `<p class="cal-note warn">${esc(T('conflict', { t: x.with.title }))} · ${esc(fmtDate(x.date, { weekday: false }))}${x.with.start ? ' ' + esc(fmtTime(x.with.start)) : ''}</p>`).join('')}
        ${it.rsvp ? `<label class="sr-rsvp"><input type="checkbox" data-i="${i}" data-rsvp${it.rsvp.on ? ' checked' : ''}> ${esc(T('rsvpItem', { d: fmtDate(it.rsvp.date, { weekday: true, year: false }) }))}</label>` : ''}
        ${details.length ? `<details class="sr-more"><summary>${esc(T('more'))}</summary><dl class="cal-dl">${details.map(([k, v]) => `<dt>${esc(T(k))}</dt><dd>${esc(v)}</dd>`).join('')}</dl></details>` : ''}
        ${c.source && c.source.quote ? `<blockquote class="cal-quote">${esc(c.source.quote)}</blockquote><button type="button" class="link-btn sr-page" data-a="page" data-page="${c.source.page || 1}">${esc(T('showPage'))}${c.source.page ? ' · ' + esc(T('page', { n: N(c.source.page) })) : ''}</button>` : ''}
      </article>`;
    }).join('');
    const count = this.items.filter((x) => x.selected).length;
    const models = (this.res.meta && this.res.meta.models || []).join(' → ');
    const html = `<div class="sr"><div class="sheet-scroll">
      <h2>${esc(T('reviewTitle'))}</h2>
      <p class="sr-doc">▤ ${esc(this.c.state.doc ? (this.c.state.doc.title || this.c.state.doc.name) : '')}${models ? ` · <span class="muted">${esc(T('model', { m: models }))}</span>` : ''}</p>
      ${info.total > (info.read || 0) ? `<p class="cal-note warn">${esc(T('tooMany', { n: N(info.total), k: N(info.read) }))}</p>` : ''}
      <p class="cal-note ${allClear ? 'ok' : 'ai'}">${esc(allClear ? T('allClear') : T('reviewNote'))}</p>
      ${this.res.notes ? `<p class="cal-note warn">${esc(this.res.notes)}</p>` : ''}
      <div class="sr-list">${cards}</div></div>
      <p class="cal-err" id="sr-err" role="alert"></p>
      <div class="cal-actions sr-foot"><button type="button" class="btn-secondary" data-a="close">${esc(T('close'))}</button><button type="button" class="btn-primary" data-a="add" id="sr-add"${count ? '' : ' disabled'}>${esc(T('addN', { n: N(count) }))}</button></div>
    </div>`;
    this.pendingReview = true; this._info = info;
    cal._openSheet(html, (a, el) => this._action(a, el));
    const body = $('cal-sheet-body');
    body.oninput = (e) => {
      const t = e.target, i = +t.dataset.i;
      if (!Number.isInteger(i) || !this.items[i]) return;
      const it = this.items[i];
      if (t.dataset.k) {
        const h = t.parentElement.querySelector('.sr-hint'); if (h) h.textContent = t.dataset.k === 'date' ? fmtDate(t.value) : fmtTime(t.value);
        it.cand[t.dataset.k] = t.value || null;
        if (t.dataset.k === 'chair') { const v = t.value || ''; it.cand.chair = v; if (!v.includes(it.cand.chairName || '\u0000')) it.cand.chairName = ''; if (!v.includes(it.cand.chairTitle || '\u0000')) it.cand.chairTitle = ''; }
        it.cand.uncertain = it.cand.uncertain.filter((k) => k !== t.dataset.k); t.closest('.sr-f').classList.remove('uncertain'); }
    };
    body.onchange = (e) => {
      const t = e.target, i = +t.dataset.i;
      if (!Number.isInteger(i) || !this.items[i]) return;
      if (t.hasAttribute('data-pick')) { this.items[i].selected = t.checked; t.closest('.sr-card').classList.toggle('on', t.checked); this._count(); }
      if (t.hasAttribute('data-rsvp')) this.items[i].rsvp.on = t.checked;
      if (t.dataset.mode) this.items[i].mode = t.dataset.mode;
    };
    body.onclick = (e) => { const b = e.target.closest('[data-a="page"]'); if (b) { e.preventDefault(); cal._closeSheet(); this.c.goToPage(Math.max(0, (+b.dataset.page || 1) - 1)); this._reopen = true; } };
  }
  /** Back to the review after looking at a page of the document. */
  reopen() { if (this.items.length) this._render(this._info || {}); else this.read(); }
  _count() { const n = this.items.filter((x) => x.selected).length; const b = $('sr-add'); if (b) { b.textContent = T('addN', { n: N(n) }); b.disabled = !n; } }

  async _action(a) {
    const cal = this.c.calendar;
    if (a === 'close') { this.pendingReview = false; cal._closeSheet(); return; }
    if (a !== 'add') return;
    const sel = this.items.filter((x) => x.selected);
    const err = $('sr-err');
    for (const it of sel) {
      if (it.rel.kind === 'cancellation') continue;
      if (!it.cand.title || !it.cand.title.trim()) { err.textContent = T('needTitle'); return; }
      if (!C.isYMD(it.cand.date)) { err.textContent = T('needDate'); return; }
    }
    const libId = await this.c.ensureSaved();
    if (!libId) { err.textContent = T('needLib'); return; }
    const doc = this.c.state.doc;
    const link = { id: libId, name: doc ? (doc.title || doc.name) : '', page: null };
    let n = 0;
    for (const it of sel) {
      const c = { ...it.cand, doc: { ...link, page: it.cand.source && it.cand.source.page ? it.cand.source.page - 1 : null } };
      const m = it.rel.match;
      if (it.rel.kind === 'cancellation' && m) { cal.upsert({ ...m, status: 'cancelled', notes: [m.notes, c.source && c.source.quote].filter(Boolean).join('\n') }, 'h_cancelled'); n++; continue; }
      if (it.rel.kind === 'reschedule' && m && it.mode === 'update') {
        cal.upsert({ ...m, date: c.date, start: c.start || m.start, end: c.end || (c.start ? null : m.end), endDate: c.endDate, status: 'scheduled', doc: c.doc, source: c.source, uncertain: c.uncertain }, 'h_rescheduled', { date: m.date, start: m.start });
        n++;
      } else if (it.rel.kind === 'update' && m) {
        // only empty fields are filled; nothing the user already has is overwritten
        const merged = { ...m };
        for (const k of ['location', 'room', 'organizer', 'chair', 'chairName', 'chairTitle', 'refNo', 'end', 'endDate', 'instructions']) if (!merged[k] && c[k]) merged[k] = c[k];
        for (const k of ['agenda', 'participants']) if ((c[k] || []).length > (merged[k] || []).length) merged[k] = c[k];
        if (!merged.doc) merged.doc = c.doc;
        cal.upsert(merged, 'h_updated');
        n++;
      } else if (c.status !== 'cancelled') { cal.upsert({ ...c, id: undefined }); n++; }
      if (it.rsvp && it.rsvp.on && C.isYMD(it.rsvp.date)) {
        cal.upsert({ title: T('rsvpTitle', { t: c.title }), date: it.rsvp.date, category: 'deadline', reminders: [0], ai: true, doc: c.doc, source: { quote: it.rsvp.text || '', page: c.source ? c.source.page : null }, notes: it.rsvp.text });
      }
    }
    this.pendingReview = false; this.items = [];
    await this.c.library.flush();
    const first = sel.find((x) => x.cand.date);
    cal._openSheet(`<div class="sr-busy"><h2>✓ ${esc(T('added', { n: N(n) }))}</h2>
      <div class="cal-actions"><button type="button" class="btn-secondary" data-a="close">${esc(T('done'))}</button><button type="button" class="btn-primary" data-a="cal">${esc(T('openCal'))}</button></div></div>`,
    (k) => { if (k === 'close') cal._closeSheet(); else if (k === 'cal') { cal._closeSheet(); this.c.openCalendar(first ? first.cand.date : null); } });
  }
}
