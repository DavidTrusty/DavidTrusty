// ChandyDocument v2.0 — calendar core: dates, Khmer numerals, recurrence, conflicts, duplicates,
// AI-extraction checks and .ics export. Pure functions (no DOM), unit-tested in tests/unit/calcore.test.mjs.
//
// Times are stored as wall-clock values in the event's time zone (default Asia/Phnom_Penh):
//   date 'YYYY-MM-DD', start/end 'HH:MM' (or null), tz 'Asia/Phnom_Penh'.

export const DEFAULT_TZ = 'Asia/Phnom_Penh';
const KM_DIGITS = '០១២៣៤៥៦៧៨៩';

/** Khmer digits → ASCII digits (other characters unchanged). */
export function asciiDigits(s) {
  return String(s == null ? '' : s).replace(/[០-៩]/g, (d) => String(KM_DIGITS.indexOf(d)));
}
/** ASCII digits → Khmer digits. */
export function khmerDigits(s) {
  return String(s == null ? '' : s).replace(/[0-9]/g, (d) => KM_DIGITS[+d]);
}

export const isYMD = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z'));
export const isHM = (s) => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
const pad = (n) => String(n).padStart(2, '0');

/** Calendar arithmetic on 'YYYY-MM-DD' strings (UTC based, so no daylight-saving surprises). */
export function ymdToUTC(ymd) { const [y, m, d] = ymd.split('-').map(Number); return Date.UTC(y, m - 1, d); }
export function utcToYMD(ms) { const d = new Date(ms); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; }
export function addDays(ymd, n) { return utcToYMD(ymdToUTC(ymd) + n * 86400000); }
export function addMonths(ymd, n) {
  const [y, m, d] = ymd.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(Math.min(d, last))}`;
}
export function weekday(ymd) { return new Date(ymdToUTC(ymd)).getUTCDay(); }   // 0 = Sunday
export function daysBetween(a, b) { return Math.round((ymdToUTC(b) - ymdToUTC(a)) / 86400000); }
export const minutes = (hm) => (isHM(hm) ? +hm.slice(0, 2) * 60 + +hm.slice(3) : null);

/** Today's date in a time zone, as 'YYYY-MM-DD'. */
export function todayIn(tz = DEFAULT_TZ, now = Date.now()) {
  try {
    const p = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(now));
    const g = (t) => p.find((x) => x.type === t).value;
    return `${g('year')}-${g('month')}-${g('day')}`;
  } catch (_) { return utcToYMD(now + 7 * 3600000); }   // Phnom Penh is UTC+7 all year
}
/** Current wall-clock 'HH:MM' in a time zone. */
export function nowHMIn(tz = DEFAULT_TZ, now = Date.now()) {
  try {
    const p = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(now));
    return `${p.find((x) => x.type === 'hour').value}:${p.find((x) => x.type === 'minute').value}`;
  } catch (_) { const d = new Date(now + 7 * 3600000); return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`; }
}
/** Offset of a time zone from UTC in minutes at a given instant. */
function tzOffset(tz, ms) {
  if (tz === DEFAULT_TZ) return 420;
  try {
    const p = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(new Date(ms));
    const g = (t) => +p.find((x) => x.type === t).value;
    return Math.round((Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute')) - Math.floor(ms / 60000) * 60000) / 60000);
  } catch (_) { return 420; }
}
/** Wall-clock date + time in a time zone → epoch milliseconds. */
export function zonedEpoch(ymd, hm, tz = DEFAULT_TZ) {
  const [h, m] = isHM(hm) ? hm.split(':').map(Number) : [0, 0];
  const guess = ymdToUTC(ymd) + (h * 60 + m) * 60000;
  let t = guess - tzOffset(tz, guess) * 60000;
  t = guess - tzOffset(tz, t) * 60000;            // second pass settles a daylight-saving edge
  return t;
}

// ------------------------------------------------------------------ events
let seq = 0;
export function newId() {
  const r = (typeof crypto !== 'undefined' && crypto.getRandomValues) ? Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(16).padStart(2, '0')).join('') : Math.random().toString(16).slice(2, 14);
  return 'ev' + Date.now().toString(36) + r + (seq++).toString(36);
}

// ------------------------------------------------------------------ reminder kinds
// A reminder is either a number — minutes before the start (0 = at the start, 1440 = one day before, at the
// same time) — or "dN@HH:MM": N days before the meeting day at a fixed clock time ("d1@19:00" = the evening
// before at 19:00, "d0@07:00" = the morning of the meeting day). Meetings without a time count from 08:00.
const REM_RE = /^d([0-7])@([01]\d|2[0-3]):([0-5]\d)$/;
export const isReminder = (r) => (typeof r === 'number' && Number.isInteger(r) && r >= 0 && r <= 40320) || (typeof r === 'string' && REM_RE.test(r));
/** Minutes before the start that a reminder stands for (for a "dN@HH:MM" reminder: given the start time). */
export function reminderMinutes(r, start) {
  if (typeof r === 'number') return r;
  const m = REM_RE.exec(r); if (!m) return 0;
  return +m[1] * 1440 + minutes(start || '08:00') - (+m[2] * 60 + +m[3]);
}
export function normalizeReminders(list) {
  const out = [];
  for (const x of list.slice(0, 20)) {
    const r = typeof x === 'string' && /^\d+$/.test(x) ? +x : x;
    if (isReminder(r) && !out.includes(r)) out.push(r);
  }
  return out.sort((a, b) => reminderMinutes(b, '08:00') - reminderMinutes(a, '08:00'));
}
/** The moment (epoch ms) a reminder fires for one occurrence. */
export function reminderEpoch(date, ev, r) {
  if (typeof r === 'string') { const m = REM_RE.exec(r); if (m) return zonedEpoch(addDays(date, -m[1]), m[2] + ':' + m[3], ev.tz); }
  return zonedEpoch(date, ev.start || '08:00', ev.tz) - r * 60000;
}

/** Normalise a (possibly partial or untrusted) event object to the stored shape. */
export function normalizeEvent(e, now = Date.now()) {
  const s = (v, max = 2000) => (v == null ? '' : String(v)).slice(0, max).trim();
  const arr = (v) => (Array.isArray(v) ? v.map((x) => s(x, 300)).filter(Boolean).slice(0, 60) : []);
  const recur = e.recur && ['daily', 'weekly', 'monthly', 'yearly'].includes(e.recur.freq)
    ? { freq: e.recur.freq, interval: Math.max(1, Math.min(52, +e.recur.interval || 1)), until: isYMD(e.recur.until) ? e.recur.until : null } : null;
  const date = isYMD(e.date) ? e.date : null;
  return {
    id: s(e.id, 80) || newId(),
    title: s(e.title, 300),
    date,
    endDate: isYMD(e.endDate) && date && e.endDate > date ? e.endDate : null,
    start: isHM(e.start) ? e.start : null,
    end: isHM(e.end) ? e.end : null,
    tz: s(e.tz, 60) || DEFAULT_TZ,
    location: s(e.location, 500), room: s(e.room, 200), organizer: s(e.organizer, 300), chair: s(e.chair, 300),
    // v3.3: the presiding official's name (with honorific) and position, as printed — parts of `chair`
    chairName: s(e.chairName, 200), chairTitle: s(e.chairTitle, 250),
    participants: arr(e.participants), agenda: arr(e.agenda),
    instructions: s(e.instructions, 3000), refNo: s(e.refNo, 120), notes: s(e.notes, 5000), dressCode: s(e.dressCode, 300),
    category: ['meeting', 'event', 'personal', 'deadline'].includes(e.category) ? e.category : 'meeting',
    status: e.status === 'cancelled' ? 'cancelled' : 'scheduled',
    recur,
    reminders: Array.isArray(e.reminders) ? normalizeReminders(e.reminders) : [30],
    doc: e.doc && e.doc.id ? { id: s(e.doc.id, 80), name: s(e.doc.name, 300), page: Number.isInteger(e.doc.page) ? e.doc.page : null } : null,
    source: e.source && (e.source.quote || e.source.page) ? { quote: s(e.source.quote, 1500), page: Number.isInteger(e.source.page) ? e.source.page : null } : null,
    ai: !!e.ai,
    uncertain: arr(e.uncertain),
    createdAt: +e.createdAt || now,
    updatedAt: +e.updatedAt || now,
    history: Array.isArray(e.history) ? e.history.slice(-30) : [],
    // v3.1: travel time typed by the user (minutes, 0 = none) → a "leave now" reminder; what came out of the meeting
    travelMin: Number.isInteger(+e.travelMin) && +e.travelMin > 0 ? Math.min(600, +e.travelMin) : 0,
    outcome: s(e.outcome, 5000),
    // v3.4.1: the meeting's folder in the library (path) and other documents linked to the meeting (invitation is `doc`)
    folder: s(e.folder, 600),
    docs: Array.isArray(e.docs) ? e.docs.filter((x) => x && x.id).slice(0, 40).map((x) => ({ id: s(x.id, 80), name: s(x.name, 300) })) : [],
  };
}

/** v3.1: "leave by" time for an event with a start time and a travel time; null if none or it would be the day before. */
export function leaveBy(ev) {
  const m = minutes(ev.start);
  if (m == null || !ev.travelMin || ev.travelMin > m) return null;
  const t = m - ev.travelMin;
  return pad(Math.floor(t / 60)) + ':' + pad(t % 60);
}

// ---- v3.1 public holidays. NEVER computed: the owner pastes or imports the official list for each year (lunar holidays
// such as Khmer New Year, Pchum Ben and the Water Festival move every year and are announced by the government).
/** Holiday entries {date, end, name} (end = last day or null). Invalid entries are dropped. */
export function normalizeHolidays(list) {
  const out = [], seen = new Set();
  for (const h of Array.isArray(list) ? list : []) {
    if (!h || !isYMD(h.date)) continue;
    const name = String(h.name || '').replace(/\s+/g, ' ').trim().slice(0, 120);
    const end = isYMD(h.end) && h.end > h.date && daysBetween(h.date, h.end) <= 10 ? h.end : null;
    const k = h.date + '|' + name;
    if (!name || seen.has(k)) continue;
    seen.add(k); out.push({ date: h.date, end, name });
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)).slice(0, 2000);
}
/**
 * Parse an official list: one holiday per line — "2027-01-01 New Year" or "2027-04-14..2027-04-16 Khmer New Year"
 * (also "–", "—", " to ", " - " between dates; Khmer digits accepted; lines starting with # ignored) — or an .ics file
 * (all-day events: DTSTART/DTEND/SUMMARY). Returns {list, bad: [line…]}.
 */
export function parseHolidays(text) {
  const raw = [], bad = [];
  const t = asciiDigits(text || '');
  if (/BEGIN:VEVENT/i.test(t)) {
    for (const blk of t.split(/BEGIN:VEVENT/i).slice(1)) {
      const un = blk.replace(/\r?\n[ \t]/g, '');
      const ds = /\nDTSTART[^:\n]*:(\d{4})(\d{2})(\d{2})/i.exec('\n' + un), de = /\nDTEND[^:\n]*:(\d{4})(\d{2})(\d{2})/i.exec('\n' + un);
      const sm = /\nSUMMARY[^:\n]*:([^\r\n]*)/i.exec('\n' + un);
      if (!ds || !sm) { bad.push(un.trim().split(/\r?\n/)[0].slice(0, 80)); continue; }
      const date = `${ds[1]}-${ds[2]}-${ds[3]}`;
      const last = de ? addDays(`${de[1]}-${de[2]}-${de[3]}`, -1) : null;     // DTEND of an all-day event is exclusive
      raw.push({ date, end: last && last > date ? last : null, name: sm[1].replace(/\\([,;\\])/g, '$1').replace(/\\n/gi, ' ') });
    }
  } else {
    for (const line of t.split(/\r?\n/)) {
      const l = line.trim();
      if (!l || l.startsWith('#')) continue;
      const m = /^(\d{4}-\d{2}-\d{2})(?:\s*(?:\.\.|–|—|\s-\s|\sto\s)\s*(\d{4}-\d{2}-\d{2}))?[\s,;:|\t]+(.+)$/.exec(l);
      if (!m || !isYMD(m[1]) || (m[2] && (!isYMD(m[2]) || m[2] < m[1] || daysBetween(m[1], m[2]) > 10))) { bad.push(l.slice(0, 80)); continue; }
      raw.push({ date: m[1], end: m[2] && m[2] > m[1] ? m[2] : null, name: m[3] });
    }
  }
  return { list: normalizeHolidays(raw), bad };
}
/** Holidays that cover one day. */
export function holidaysOn(list, ymd) { return (list || []).filter((h) => h.date === ymd || (h.end && h.date <= ymd && ymd <= h.end)); }

/** Occurrences of one event that fall inside [from, to] (inclusive 'YYYY-MM-DD'). */
export function occurrences(ev, from, to, max = 400) {
  if (!ev.date) return [];
  const span = ev.endDate ? daysBetween(ev.date, ev.endDate) : 0;
  const out = [];
  const push = (d) => {
    // a multi-day event appears on each of its days
    for (let k = 0; k <= span; k++) {
      const day = addDays(d, k);
      if (day >= from && day <= to) out.push({ ev, date: day, first: k === 0, last: k === span, key: ev.id + '@' + d + (span ? '+' + k : '') });
    }
  };
  if (!ev.recur) { push(ev.date); return out; }
  const { freq, interval, until } = ev.recur;
  const end = until && until < to ? until : to;
  let d = ev.date, n = 0;
  // jump close to the window for daily/weekly series
  if (freq === 'daily' || freq === 'weekly') {
    const step = (freq === 'daily' ? 1 : 7) * interval;
    const gap = daysBetween(d, from) - span;
    if (gap > 0) { const jumps = Math.floor(gap / step); d = addDays(d, jumps * step); }
  }
  while (d <= end && n < max) {
    if (addDays(d, span) >= from) push(d);
    n++;
    if (freq === 'daily') d = addDays(d, interval);
    else if (freq === 'weekly') d = addDays(d, 7 * interval);
    else if (freq === 'monthly') d = addMonths(ev.date, interval * n);
    else d = addMonths(ev.date, 12 * interval * n);
  }
  return out;
}

/** All occurrences of a list of events within a window, sorted by date then time. */
export function expand(events, from, to, { includeCancelled = true } = {}) {
  const all = [];
  for (const ev of events) if (includeCancelled || ev.status !== 'cancelled') all.push(...occurrences(ev, from, to));
  return all.sort(byWhen);
}
export function byWhen(a, b) {
  return a.date < b.date ? -1 : a.date > b.date ? 1 : (minutes(a.ev.start) ?? -1) - (minutes(b.ev.start) ?? -1) || a.ev.title.localeCompare(b.ev.title);
}

/** Do two timed occurrences on the same day overlap? (untimed / all-day ones never "conflict") */
export function overlaps(a, b) {
  if (a.date !== b.date || a.ev.id === b.ev.id) return false;
  if (a.ev.status === 'cancelled' || b.ev.status === 'cancelled') return false;
  const as = minutes(a.ev.start), bs = minutes(b.ev.start);
  if (as == null || bs == null) return false;
  const ae = minutes(a.ev.end) ?? as + 60, be = minutes(b.ev.end) ?? bs + 60;
  return as < be && bs < ae;
}
/** Occurrences of `others` that clash with event `ev` (checked over its own first 60 days). */
export function conflictsFor(ev, others) {
  if (!ev.date || !ev.start || ev.status === 'cancelled') return [];
  const mine = occurrences(ev, ev.date, addDays(ev.date, ev.recur ? 60 : (ev.endDate ? daysBetween(ev.date, ev.endDate) : 0)));
  const theirs = expand(others.filter((o) => o.id !== ev.id), ev.date, addDays(ev.date, 60), { includeCancelled: false });
  const out = [];
  for (const m of mine) for (const t of theirs) if (overlaps(m, t)) out.push({ date: m.date, with: t.ev });
  return out;
}

// ------------------------------------------------------------------ duplicates, changes, cancellations
/** Simple similarity of two titles (0..1) on word sets; Khmer has no spaces, so short character runs are used too. */
export function similarity(a, b) {
  const norm = (s) => asciiDigits(s).toLowerCase().replace(/[\s\u200b.,;:!?()«»"'“”\-–—/]+/g, ' ').trim();
  const A = norm(a), B = norm(b);
  if (!A || !B) return 0;
  if (A === B) return 1;
  const grams = (s) => { const t = s.replace(/ /g, ''); const g = new Set(); for (let i = 0; i < t.length - 2; i++) g.add(t.slice(i, i + 3)); return g; };
  const ga = grams(A), gb = grams(B);
  if (!ga.size || !gb.size) return A.includes(B) || B.includes(A) ? 0.8 : 0;
  let inter = 0; for (const g of ga) if (gb.has(g)) inter++;
  return (2 * inter) / (ga.size + gb.size);
}

/**
 * How does a candidate (e.g. from a newly scanned letter) relate to existing events?
 * Returns {kind:'new'|'duplicate'|'reschedule'|'cancellation'|'update', match?}
 *  - duplicate: same day and start time (or same reference number and day) and a similar title
 *  - reschedule: same reference number, or very similar title, within ±60 days, but a different date/time
 *  - cancellation: the candidate says it is cancelled and matches an existing event
 *  - update: same day/time/title but extra details (location, agenda…) differ
 */
export function relate(cand, events) {
  let best = null, bestScore = 0;
  for (const ev of events) {
    if (!ev.date || ev.status === 'cancelled' && cand.status !== 'cancelled') continue;
    const sim = similarity(cand.title, ev.title);
    const sameRef = cand.refNo && ev.refNo && asciiDigits(cand.refNo).replace(/\s/g, '') === asciiDigits(ev.refNo).replace(/\s/g, '');
    const near = cand.date && Math.abs(daysBetween(ev.date, cand.date)) <= 60;
    const score = (sameRef ? 0.6 : 0) + sim * (near || !cand.date ? 1 : 0.4) + (cand.date === ev.date ? 0.25 : 0) + (cand.start && cand.start === ev.start ? 0.15 : 0);
    if (score > bestScore) { bestScore = score; best = { ev, sim, sameRef, sameDay: cand.date === ev.date, sameTime: (cand.start || null) === (ev.start || null) }; }
  }
  if (!best || bestScore < 0.62) return { kind: 'new' };
  const { ev, sim, sameRef, sameDay, sameTime } = best;
  if (cand.status === 'cancelled') return { kind: 'cancellation', match: ev };
  if (!(sim >= 0.55 || sameRef)) return { kind: 'new' };
  if (sameDay && sameTime) {
    const diff = ['location', 'room', 'endDate', 'end'].filter((k) => (cand[k] || '') && (cand[k] || '') !== (ev[k] || ''));
    const moreAgenda = (cand.agenda || []).length > (ev.agenda || []).length;
    return diff.length || moreAgenda ? { kind: 'update', match: ev, fields: diff } : { kind: 'duplicate', match: ev };
  }
  return { kind: 'reschedule', match: ev, from: { date: ev.date, start: ev.start } };
}

// ------------------------------------------------------------------ checks on AI-extracted values ("never invent")
/** Does the quoted source passage contain the given date/time (as written in Khmer or Latin digits)? */
export function supportedBySource(field, value, quote) {
  if (!value) return true;
  const q = asciiDigits(quote || '');
  if (!q) return false;
  if (field === 'date') {
    const [y, m, d] = value.split('-').map(Number);
    const hasDay = new RegExp(`(^|\\D)0?${d}(\\D|$)`).test(q);
    const hasYear = q.includes(String(y)) || /ឆ្នាំ|year/i.test(quote) === false;   // the year may be implicit in a schedule
    const months = ['មករា', 'កុម្ភៈ', 'មីនា', 'មេសា', 'ឧសភា', 'មិថុនា', 'កក្កដា', 'សីហា', 'កញ្ញា', 'តុលា', 'វិច្ឆិកា', 'ធ្នូ'];
    const en = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
    const hasMonth = q.includes(months[m - 1]) || q.toLowerCase().includes(en[m - 1]) || new RegExp(`(^|\\D)0?${d}\\s*[./-]\\s*0?${m}(\\D|$)`).test(q) || new RegExp(`(^|\\D)0?${m}\\s*/\\s*0?${d}(\\D|$)`).test(q);
    return hasDay && hasMonth && hasYear;
  }
  if (field === 'time') {
    const [h, mi] = value.split(':').map(Number);
    const h12 = h > 12 ? h - 12 : h;
    const re = new RegExp(`(^|\\D)0?(${h}|${h12})\\s*[:.ៈh]\\s*${pad(mi)}`);
    if (re.test(q)) return true;
    if (mi === 0) return new RegExp(`(ម៉ោង|at)\\s*0?(${h}|${h12})(\\D|$)`, 'i').test(q);
    return false;
  }
  return true;
}

// ------------------------------------------------------------------ .ics export (RFC 5545)
function icsText(s) { return String(s || '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/[,;]/g, (c) => '\\' + c); }
function fold(line) {
  // fold at 73 octets of UTF-8, never inside a character
  const enc = new TextEncoder(); const out = []; let cur = ''; let n = 0;
  for (const ch of line) { const l = enc.encode(ch).length; if (n + l > 73) { out.push(cur); cur = ' ' + ch; n = 1 + l; } else { cur += ch; n += l; } }
  out.push(cur); return out.join('\r\n');
}
const icsUTC = (ms) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
export function toICS(events, { name = 'ChandyDocument', now = Date.now() } = {}) {
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//ChandyDocument//Calendar 2.0//KM', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:' + icsText(name)];
  for (const e of events) {
    if (!e.date) continue;
    L.push('BEGIN:VEVENT', 'UID:' + e.id + '@chandydocument', 'DTSTAMP:' + icsUTC(now));
    if (e.start) {
      const s = zonedEpoch(e.date, e.start, e.tz), en = e.end ? zonedEpoch(e.endDate || e.date, e.end, e.tz) : s + 3600000;
      L.push('DTSTART:' + icsUTC(s), 'DTEND:' + icsUTC(Math.max(en, s + 60000)));
    } else {
      L.push('DTSTART;VALUE=DATE:' + e.date.replace(/-/g, ''), 'DTEND;VALUE=DATE:' + addDays(e.endDate || e.date, 1).replace(/-/g, ''));
    }
    L.push('SUMMARY:' + icsText(e.title || '—'));
    const loc = [e.location, e.room].filter(Boolean).join(' · ');
    if (loc) L.push('LOCATION:' + icsText(loc));
    const desc = [e.organizer && 'អង្គភាព: ' + e.organizer, e.chair && 'អធិបតីភាព: ' + e.chair, e.refNo && 'លេខលិខិត: ' + e.refNo, e.dressCode && 'សម្លៀកបំពាក់: ' + e.dressCode, e.agenda.length && 'របៀបវារៈ:\n' + e.agenda.join('\n'), e.instructions].filter(Boolean).join('\n');
    if (desc) L.push('DESCRIPTION:' + icsText(desc));
    if (e.status === 'cancelled') L.push('STATUS:CANCELLED');
    if (e.recur) {
      const f = { daily: 'DAILY', weekly: 'WEEKLY', monthly: 'MONTHLY', yearly: 'YEARLY' }[e.recur.freq];
      L.push('RRULE:FREQ=' + f + (e.recur.interval > 1 ? ';INTERVAL=' + e.recur.interval : '') + (e.recur.until ? ';UNTIL=' + e.recur.until.replace(/-/g, '') + 'T235959Z' : ''));
    }
    for (const r of e.reminders || []) {
      // relative to DTSTART: the start time, or midnight for a meeting without a time (the app counts from 08:00)
      let before = reminderMinutes(r, e.start || '08:00');
      if (!e.start) before -= 480;
      const trig = before >= 0 ? '-PT' + before + 'M' : 'PT' + (-before) + 'M';
      L.push('BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + icsText(e.title || 'Meeting'), 'TRIGGER:' + trig, 'END:VALARM');
    }
    L.push('END:VEVENT');
  }
  L.push('END:VCALENDAR');
  return L.map(fold).join('\r\n') + '\r\n';
}

// ------------------------------------------------------------------ reminders
/** Reminders due in (lastCheck, now] that have not fired yet. */
export function dueReminders(events, fired, lastCheck, now) {
  const out = [];
  const from = utcToYMD(now - 3 * 86400000), to = utcToYMD(now + 32 * 86400000);
  for (const o of expand(events, from, to, { includeCancelled: false })) {
    if (!o.first) continue;
    const startAt = zonedEpoch(o.date, o.ev.start || '08:00', o.ev.tz);
    for (const r of o.ev.reminders || []) {
      const at = reminderEpoch(o.date, o.ev, r);
      const key = o.key + '#' + r;
      // missed while the app was closed: still shown when it opens, up to 6 hours late and never after the start
      // (except the "at start" reminder itself)
      if (at <= now && at > Math.max(lastCheck, now - 6 * 3600000) && !fired[key] && (now <= startAt + 60000 || at >= startAt)) {
        out.push({ key, at, occ: o, minutesBefore: Math.max(0, Math.round((startAt - at) / 60000)), late: now - at > 120000 });
      }
    }
    // v3.1 "leave now": start time minus the travel time the user typed (no location service is used)
    if (o.ev.travelMin && o.ev.start) {
      const at = startAt - o.ev.travelMin * 60000, key = o.key + '#leave';
      if (at <= now && at > Math.max(lastCheck, now - 6 * 3600000) && !fired[key] && now <= startAt) {
        out.push({ key, at, occ: o, leave: true, minutesBefore: o.ev.travelMin, late: now - at > 120000 });
      }
    }
  }
  return out.sort((a, b) => a.at - b.at);
}

// Khmer weekday names as printed in letters (index = 0 Sunday … 6 Saturday, like C.weekday)
const WD_KM = [['អាទិត្យ'], ['ច័ន្ទ', 'ចន្ទ'], ['អង្គារ'], ['ពុធ'], ['ព្រហស្បតិ៍', 'ព្រហស្បត្តិ៍', 'ព្រហស្បតិ'], ['សុក្រ'], ['សៅរ៍', 'សៅរិ៍']];
const WD_EN = [/\bsun(day)?\b/i, /\bmon(day)?\b/i, /\btue(s(day)?)?\b/i, /\bwed(nesday)?\b/i, /\bthu(rs(day)?)?\b/i, /\bfri(day)?\b/i, /\bsat(urday)?\b/i];
/** The weekday printed in a date text ("ថ្ងៃពុធ ទី១៦ …"), or -1 if none / more than one. */
export function weekdayIn(text) {
  const hits = new Set();
  WD_KM.forEach((names, i) => { if (names.some((n) => text.includes('ថ្ងៃ' + n) || text.includes('ថ្ងៃ ' + n))) hits.add(i); });
  WD_EN.forEach((re, i) => { if (re.test(text)) hits.add(i); });
  return hits.size === 1 ? [...hits][0] : -1;
}

/** v3.3: the presiding official for display: {name, title, text} (text = the full value as printed), or null. */
export function chairOf(e) {
  if (!e || !e.chair) return null;
  const name = e.chairName && e.chair.includes(e.chairName) ? e.chairName : '';
  const title = e.chairTitle && e.chair.includes(e.chairTitle) ? e.chairTitle : '';
  return { name, title, text: e.chair };
}
