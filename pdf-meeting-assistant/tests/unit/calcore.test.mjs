// TEST-ONLY unit tests for the v2.0 calendar core (node --test tests/unit/calcore.test.mjs)
import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../../public/assets/js/calcore.js';

const ev = (o) => C.normalizeEvent({ title: 'Meeting', date: '2026-12-10', start: '09:00', end: '10:30', ...o }, 1);

test('Khmer and ASCII digits convert both ways', () => {
  assert.equal(C.asciiDigits('ថ្ងៃទី១៥ ខែធ្នូ ឆ្នាំ២០២៦ ម៉ោង ០៨:៣០'), 'ថ្ងៃទី15 ខែធ្នូ ឆ្នាំ2026 ម៉ោង 08:30');
  assert.equal(C.khmerDigits('2026-12-15'), '២០២៦-១២-១៥');
});

test('date arithmetic: month ends, leap years, weekdays', () => {
  assert.equal(C.addMonths('2026-01-31', 1), '2026-02-28');
  assert.equal(C.addMonths('2028-01-31', 1), '2028-02-29');
  assert.equal(C.addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(C.weekday('2026-12-03'), 4);
  assert.equal(C.daysBetween('2026-12-01', '2027-01-01'), 31);
});

test('Phnom Penh wall clock ↔ epoch (UTC+7, no daylight saving)', () => {
  assert.equal(new Date(C.zonedEpoch('2026-12-10', '09:00')).toISOString(), '2026-12-10T02:00:00.000Z');
  assert.equal(C.todayIn('Asia/Phnom_Penh', Date.parse('2026-12-02T18:30:00Z')), '2026-12-03');
  assert.equal(C.nowHMIn('Asia/Phnom_Penh', Date.parse('2026-12-02T18:30:00Z')), '01:30');
});

test('another time zone is honoured when a document states it', () => {
  // 09:00 in Bangkok (UTC+7) = 09:00 Phnom Penh; 09:00 in Tokyo (UTC+9) = 07:00 Phnom Penh
  assert.equal(C.zonedEpoch('2026-12-10', '09:00', 'Asia/Tokyo'), C.zonedEpoch('2026-12-10', '07:00'));
});

test('normalizeEvent rejects malformed values instead of guessing', () => {
  const e = C.normalizeEvent({ title: ' x ', date: '2026-13-40', start: '25:00', end: '9am', category: 'party', reminders: ['30', -5, 'x', 99999] });
  assert.equal(e.date, null); assert.equal(e.start, null); assert.equal(e.end, null);
  assert.equal(e.category, 'meeting'); assert.deepEqual(e.reminders, [30]);
  assert.equal(e.title, 'x');
});

test('recurrence: weekly, monthly on the 31st, until, multi-day', () => {
  const w = ev({ recur: { freq: 'weekly', interval: 1, until: '2027-01-07' } });
  assert.deepEqual(C.occurrences(w, '2026-12-01', '2027-01-31').map((o) => o.date), ['2026-12-10', '2026-12-17', '2026-12-24', '2026-12-31', '2027-01-07']);
  const m = ev({ date: '2026-01-31', recur: { freq: 'monthly', interval: 1 } });
  assert.deepEqual(C.occurrences(m, '2026-01-01', '2026-05-31').map((o) => o.date), ['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30', '2026-05-31']);
  const md = ev({ endDate: '2026-12-12' });
  assert.deepEqual(C.occurrences(md, '2026-12-01', '2026-12-31').map((o) => o.date), ['2026-12-10', '2026-12-11', '2026-12-12']);
  // far-future window on a daily series stays fast and correct
  const d = ev({ date: '2020-01-01', recur: { freq: 'daily', interval: 2 } });
  assert.equal(C.occurrences(d, '2026-12-01', '2026-12-05').length, 3);
});

test('conflicts: overlapping times clash, cancelled and untimed do not', () => {
  const a = ev({ id: 'a' }), b = ev({ id: 'b', start: '10:00', end: '11:00' }), c = ev({ id: 'c', start: '10:30', end: '11:00' });
  assert.equal(C.conflictsFor(a, [b]).length, 1);
  assert.equal(C.conflictsFor(a, [c]).length, 0);
  assert.equal(C.conflictsFor(a, [ev({ id: 'd', start: null })]).length, 0);
  assert.equal(C.conflictsFor(a, [ev({ id: 'e', status: 'cancelled' })]).length, 0);
});

test('relate(): duplicate, reschedule, cancellation, update and new', () => {
  const base = ev({ id: 'x', title: 'ប្រជុំគណៈកម្មការអន្តរក្រសួង ស្តីពីថវិកា', refNo: '១២៣ សជណ', location: 'សាលប្រជុំ ក' });
  assert.equal(C.relate({ ...base, id: 'n' }, [base]).kind, 'duplicate');
  assert.equal(C.relate({ ...base, id: 'n', date: '2026-12-12' }, [base]).kind, 'reschedule');
  assert.equal(C.relate({ ...base, id: 'n', status: 'cancelled' }, [base]).kind, 'cancellation');
  assert.equal(C.relate({ ...base, id: 'n', location: 'សាលប្រជុំ ខ' }, [base]).kind, 'update');
  assert.equal(C.relate(ev({ title: 'សិក្ខាសាលាបណ្តុះបណ្តាល' }), [base]).kind, 'new');
});

test('never invent: dates and times must appear in the quoted passage', () => {
  const q = '…នឹងប្រព្រឹត្តទៅនៅថ្ងៃសៅរ៍ ទី៥ ខែធ្នូ ឆ្នាំ២០២៦ វេលាម៉ោង ០៨:៣០ព្រឹក…';
  assert.ok(C.supportedBySource('date', '2026-12-05', q));
  assert.ok(!C.supportedBySource('date', '2026-12-06', q));
  assert.ok(C.supportedBySource('time', '08:30', q));
  assert.ok(!C.supportedBySource('time', '09:00', q));
  assert.ok(C.supportedBySource('time', '14:00', 'at 2:00 pm, 14/12/2026'));
  assert.ok(C.supportedBySource('date', '2026-12-14', 'Date: 14/12/2026'));
  assert.ok(!C.supportedBySource('date', '2026-12-14', ''));
});

test('.ics export: valid structure, Khmer text escaped and folded, alarms, recurrence, cancelled', () => {
  const ics = C.toICS([ev({ id: 'i1', title: 'ប្រជុំ; ពិភាក្សា, ថវិកា', reminders: [30, 1440], recur: { freq: 'weekly', interval: 2 } }), ev({ id: 'i2', start: null, status: 'cancelled', reminders: [] })], { now: 0 });
  assert.match(ics, /^BEGIN:VCALENDAR\r\n/);
  assert.match(ics, /DTSTART:20261210T020000Z/);
  assert.match(ics, /SUMMARY:ប្រជុំ\\; ពិភាក្សា\\, ថវិកា/);
  assert.match(ics, /RRULE:FREQ=WEEKLY;INTERVAL=2/);
  assert.equal((ics.match(/BEGIN:VALARM/g) || []).length, 2);
  assert.match(ics, /DTSTART;VALUE=DATE:20261210/);
  assert.match(ics, /STATUS:CANCELLED/);
  for (const line of ics.split('\r\n')) assert.ok(new TextEncoder().encode(line).length <= 75, 'line too long: ' + line);
});

test('reminders fire once, at the right time, not for cancelled events', () => {
  const e = ev({ id: 'r', reminders: [30] });
  const at = C.zonedEpoch('2026-12-10', '09:00') - 30 * 60000;
  assert.equal(C.dueReminders([e], {}, at - 60000, at - 1000).length, 0);
  const due = C.dueReminders([e], {}, at - 60000, at + 1000);
  assert.equal(due.length, 1);
  assert.equal(C.dueReminders([e], { [due[0].key]: 1 }, at - 60000, at + 1000).length, 0);
  assert.equal(C.dueReminders([ev({ id: 'c', status: 'cancelled' })], {}, at - 60000, at + 1000).length, 0);
});

test('reminder kinds: day before, evening before at a time, hours, custom; exact firing times; .ics alarms', () => {
  const e = ev({ id: 'k', date: '2026-12-10', start: '08:30', reminders: [30, 60, 1440, 'd1@19:00', 'd0@07:00', 45, 'd9@19:00', 'd1@25:00'] });
  assert.deepEqual(e.reminders, [1440, 'd1@19:00', 60, 'd0@07:00', 45, 30], 'invalid kinds dropped, sorted earliest first (counted from 08:00; ties keep their order)');
  const at = (r) => C.reminderEpoch('2026-12-10', e, r);
  assert.equal(at(1440), C.zonedEpoch('2026-12-09', '08:30'));
  assert.equal(at('d1@19:00'), C.zonedEpoch('2026-12-09', '19:00'));
  assert.equal(at('d0@07:00'), C.zonedEpoch('2026-12-10', '07:00'));
  assert.equal(at(60), C.zonedEpoch('2026-12-10', '07:30'));
  // each fires once, at its own moment
  for (const r of e.reminders) {
    const t = at(r);
    const due = C.dueReminders([e], {}, t - 60000, t + 500);
    assert.equal(due.length, 1, 'fires: ' + r); assert.equal(due[0].at, t);
    assert.equal(due[0].late, false);
  }
  // missed while closed: shown on opening, marked late; not after the meeting has started
  const t = at('d1@19:00');
  const late = C.dueReminders([e], {}, t - 3600000, t + 2 * 3600000);
  assert.ok(late.some((d) => d.key.endsWith('#d1@19:00') && d.late));
  const afterStart = C.dueReminders([ev({ id: 'k2', date: '2026-12-10', start: '08:30', reminders: [60] })], {}, 0, C.zonedEpoch('2026-12-10', '09:00'));
  assert.equal(afterStart.length, 0, 'a 1-hour reminder is not shown once the meeting has begun');
  // .ics: relative alarms, also for the clock-time kinds
  const ics = C.toICS([e], { now: 0 }).replace(/\r\n /g, '');
  for (const trig of ['-PT1440M', '-PT810M', '-PT90M', '-PT60M', '-PT45M', '-PT30M']) assert.ok(ics.includes('TRIGGER:' + trig), trig);
  // a meeting without a time: counted from 08:00 in the app; the .ics alarm is relative to midnight
  const ad = C.toICS([ev({ id: 'ad', start: null, end: null, reminders: [60, 'd1@19:00'] })], { now: 0 }).replace(/\r\n /g, '');
  assert.ok(ad.includes('TRIGGER:PT420M') && ad.includes('TRIGGER:-PT300M'), ad);
});

test('dress code is kept and exported', () => {
  const e = ev({ id: 'dc', dressCode: 'ឈុតផ្លូវការ ពណ៌ខ្មៅ' });
  assert.equal(e.dressCode, 'ឈុតផ្លូវការ ពណ៌ខ្មៅ');
  assert.ok(C.toICS([e], { now: 0 }).replace(/\r\n /g, '').includes('សម្លៀកបំពាក់: ឈុតផ្លូវការ'));
});

test('weekday printed in a date text (for the weekday check of letters)', () => {
  assert.equal(C.weekdayIn('ថ្ងៃពុធ ទី១៦ ខែធ្នូ ឆ្នាំ២០២៦'), 3);
  assert.equal(C.weekdayIn('ថ្ងៃច័ន្ទ ទី២៣ ខែធ្នូ ឆ្នាំ២០២៦'), 1);
  assert.equal(C.weekdayIn('ថ្ងៃព្រហស្បតិ៍ ទី១៧ ខែធ្នូ'), 4);
  assert.equal(C.weekdayIn('Tuesday, 29 December 2026'), 2);
  assert.equal(C.weekdayIn('ទី២៣ ខែធ្នូ ឆ្នាំ២០២៦'), -1, 'no weekday printed');
  assert.equal(C.weekdayIn('ថ្ងៃសុក្រ និងថ្ងៃសៅរ៍'), -1, 'two weekdays: no check');
  assert.equal(C.weekdayIn('ឯកឧត្តម សាកល្បង ចន្ទតារា'), -1, 'a name containing ចន្ទ is not a weekday');
  assert.equal(C.weekday('2026-12-23'), 3);
});

test('v3.1 public holidays: official list lines (Khmer digits, ranges), .ics import, bad lines reported, nothing guessed', () => {
  const r = C.parseHolidays('# ឆ្នាំ២០២៧ (synthetic test list)\n២០២៧-០១-០១ ទិវាចូលឆ្នាំសកល\n2027-04-14..2027-04-16 ពិធីបុណ្យចូលឆ្នាំខ្មែរ\n2027-05-01 – 2027-05-01 Labour Day\nnot a holiday\n2027-13-01 bad month\n2027-01-01..2027-03-01 too long');
  assert.deepEqual(r.list.map((h) => [h.date, h.end]), [['2027-01-01', null], ['2027-04-14', '2027-04-16'], ['2027-05-01', null]]);
  assert.equal(r.bad.length, 3);
  const ics = C.parseHolidays('BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nDTSTART;VALUE=DATE:20270414\r\nDTEND;VALUE=DATE:20270417\r\nSUMMARY:Khmer New Year\\, test\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nSUMMARY:no date\r\nEND:VEVENT\r\nEND:VCALENDAR');
  assert.deepEqual(ics.list, [{ date: '2027-04-14', end: '2027-04-16', name: 'Khmer New Year, test' }], 'DTEND of an all-day event is exclusive');
  assert.equal(ics.bad.length, 1);
  assert.equal(C.holidaysOn(r.list, '2027-04-15').length, 1);
  assert.equal(C.holidaysOn(r.list, '2027-04-17').length, 0);
  assert.equal(C.normalizeHolidays([{ date: '2027-01-01', name: 'x' }, { date: '2027-01-01', name: 'x' }, { date: 'bad', name: 'y' }]).length, 1, 'duplicates and invalid dates dropped');
});

test('v3.1 travel time: leave-by time and a "leave now" reminder at start minus travel', () => {
  const e = ev({ start: '09:00', travelMin: 40, reminders: [] });
  assert.equal(C.leaveBy(e), '08:20');
  assert.equal(C.leaveBy(ev({ start: '00:20', travelMin: 40 })), null, 'would be the day before');
  assert.equal(C.leaveBy(ev({ travelMin: 0 })), null);
  assert.equal(ev({ travelMin: 9999 }).travelMin, 600);
  const at = C.zonedEpoch('2026-12-10', '08:20', e.tz);
  assert.equal(C.dueReminders([e], {}, at - 60000, at - 1000).length, 0);
  const due = C.dueReminders([e], {}, at - 60000, at + 1000);
  assert.equal(due.length, 1); assert.ok(due[0].leave); assert.equal(due[0].minutesBefore, 40);
  assert.equal(C.dueReminders([e], { [due[0].key]: 1 }, at - 60000, at + 1000).length, 0, 'fires once');
  assert.equal(ev({ outcome: 'Agreed to proceed' }).outcome, 'Agreed to proceed');
});
