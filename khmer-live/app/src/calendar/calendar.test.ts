import { describe, expect, it } from 'vitest';
import { Library, memoryVault } from '../docs/library';
import { NOW, at, library } from '../intel/fixtures.test-util';
import { itemsOn, monthGrid, upcoming, weekDays } from './grid';
import { escapeText, foldLine, toIcs } from './ics';
import { deleteItem, dismissSuggestion, dismissedSuggestions, listItems, saveItem, type CalendarItem } from './model';
import { dueReminders, reminderTime } from './reminders';
import { confirmSuggestion, suggestItems } from './suggest';

const item = (p: Partial<CalendarItem> = {}): CalendarItem => ({
  id: 'i1', title: 'ប្រជុំ', kind: 'event', start: at(10, 9), allDay: false, done: false, notes: '', createdFrom: 'manual', createdAt: NOW, ...p,
});

describe('calendar suggestions from minutes', () => {
  const docs = library();
  const sug = suggestItems(docs);

  it('finds actions with a stated deadline, dated follow-ups and meeting dates in lines — never from the recycle bin', () => {
    const ids = sug.map((s) => s.id);
    expect(ids).toContain('sug:budget:action:0');
    expect(ids).toContain('sug:budget:action:1'); // deadline "next week": suggested, but without a date
    expect(ids).not.toContain('sug:budget:action:2'); // no deadline stated
    expect(ids).toContain('sug:budget:follow:0');
    expect(ids).toContain('sug:budget:line:2');
    expect(ids.some((i) => i.includes('trashed'))).toBe(false);
    const a0 = sug.find((s) => s.id === 'sug:budget:action:0')!;
    expect(a0).toMatchObject({ kind: 'deadline', start: new Date(2026, 11, 10).getTime(), tentative: false, docId: 'budget', lineIndex: 1 });
    expect(a0.sourceText).toContain('10/12/2026');
    expect(sug.find((s) => s.id === 'sug:budget:action:1')!.start).toBeUndefined();
    expect(sug.find((s) => s.id === 'sug:budget:line:2')).toMatchObject({ kind: 'event', start: new Date(2027, 0, 15).getTime(), lineIndex: 2 });
  });

  it('tentative wording is flagged and cannot be confirmed without review', () => {
    const t = sug.find((s) => s.id === 'sug:budget:line:3')!;
    expect(t.tentative).toBe(true);
    expect(() => confirmSuggestion(t, { title: t.title, start: t.start!, allDay: true })).toThrow(/reviewed/);
    expect(confirmSuggestion(t, { title: t.title, start: t.start!, allDay: true, reviewed: true }).createdFrom).toBe('suggestion');
  });

  it('nothing is created without the user: a missing date or title is refused; the user’s edits win', () => {
    const noDate = sug.find((s) => s.id === 'sug:budget:action:1')!;
    expect(() => confirmSuggestion(noDate, { title: 'x', start: undefined as unknown as number, allDay: true })).toThrow(/date/);
    const s = sug.find((x) => x.id === 'sug:budget:action:0')!;
    expect(() => confirmSuggestion(s, { title: '  ', start: s.start!, allDay: true })).toThrow(/title/);
    const c = confirmSuggestion(s, { title: 'Report to the Minister', start: at(11), allDay: true }, NOW);
    expect(c).toMatchObject({ title: 'Report to the Minister', start: at(11), kind: 'deadline', docId: 'budget', lineIndex: 1, suggestionId: s.id, done: false, createdAt: NOW });
  });

  it('dismissed and confirmed suggestions are not offered again', () => {
    expect(suggestItems(docs, { exclude: ['sug:budget:action:0'] }).some((s) => s.id === 'sug:budget:action:0')).toBe(false);
  });
});

describe('calendar records (encrypted, through the Library)', () => {
  it('round-trips items as cal:<id> records, validates, deletes', async () => {
    const vault = memoryVault();
    const lib = await Library.open(vault);
    await saveItem(lib, item({ id: 'b', start: at(12) }));
    await saveItem(lib, item({ id: 'a', title: '  ថវិកា  ', start: at(5) }));
    await expect(saveItem(lib, item({ id: 'c', title: '' }))).rejects.toThrow();
    await expect(saveItem(lib, item({ id: 'd', start: NaN }))).rejects.toThrow();
    const reopened = await Library.open(vault);
    const items = await listItems(reopened);
    expect(items.map((i) => [i.id, i.title])).toEqual([['a', 'ថវិកា'], ['b', 'ប្រជុំ']]);
    expect((await reopened.listRecords('cal:')).map((r) => r.key).sort()).toEqual(['cal:a', 'cal:b']);
    const raw = (await vault.all()).map((s) => new TextDecoder().decode(new Uint8Array(s.data))).join('');
    expect(raw).not.toContain('ថវិកា');
    await deleteItem(reopened, 'a');
    expect((await listItems(reopened)).map((i) => i.id)).toEqual(['b']);
    await dismissSuggestion(reopened, 'sug:x');
    await dismissSuggestion(reopened, 'sug:x');
    expect(await dismissedSuggestions(reopened)).toEqual(['sug:x']);
    expect((await listItems(reopened)).length).toBe(1); // the dismissed list is not a calendar item
  });
});

describe('ICS export (RFC 5545)', () => {
  const ics = toIcs([
    item({ id: 'x1', title: 'ប្រជុំ; ថវិកា, ឆ្នាំ 2027\\ថ្មី', notes: 'line one\nline two', start: Date.UTC(2026, 11, 10, 2, 0) }),
    item({ id: 'x2', kind: 'deadline', title: 'រៀបចំរបាយការណ៍ហិរញ្ញវត្ថុសម្រាប់ក្រសួងសេដ្ឋកិច្ច និងហិរញ្ញវត្ថុ មុនការប្រជុំពេញអង្គ', allDay: true, start: new Date(2026, 11, 10).getTime() }),
    item({ id: 'x3', kind: 'task', done: true, title: 'done task' }),
  ], { now: Date.UTC(2026, 11, 4, 3, 4, 5) });
  const lines = ics.split('\r\n');

  it('has the calendar envelope, CRLF line ends and UTC/DATE values', () => {
    expect(ics.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:')).toBe(true);
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(ics.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/);
    expect(lines).toContain('DTSTART:20261210T020000Z');
    expect(lines).toContain('DTEND:20261210T030000Z');
    expect(lines).toContain('DTSTAMP:20261204T030405Z');
    expect(lines).toContain('DTSTART;VALUE=DATE:20261210');
    expect(lines).toContain('DTEND;VALUE=DATE:20261211');
    expect(lines).toContain('UID:x1@khmer-live');
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(2); // the completed task is left out
    expect(ics.match(/BEGIN:VALARM/g)).toHaveLength(2);
  });

  it('escapes TEXT values', () => {
    expect(escapeText('a;b,c\\d\ne')).toBe('a\\;b\\,c\\\\d\\ne');
    expect(ics.replace(/\r\n /g, '')).toContain('SUMMARY:ប្រជុំ\\; ថវិកា\\, ឆ្នាំ 2027\\\\ថ្មី');
    expect(ics).toContain('DESCRIPTION:line one\\nline two');
  });

  it('folds long lines at 75 octets without cutting a UTF-8 character; unfolding restores the text', () => {
    const enc = new TextEncoder();
    for (const l of lines) expect(enc.encode(l).length, l).toBeLessThanOrEqual(75);
    expect(lines.some((l) => l.startsWith(' '))).toBe(true);
    const unfolded = ics.replace(/\r\n /g, '');
    expect(unfolded).toContain('SUMMARY:រៀបចំរបាយការណ៍ហិរញ្ញវត្ថុសម្រាប់ក្រសួងសេដ្ឋកិច្ច និងហិរញ្ញវត្ថុ មុនការប្រជុំពេញអង្គ');
    // valid UTF-8 throughout (a cut character would make the strict decoder throw)
    expect(() => new TextDecoder('utf-8', { fatal: true }).decode(enc.encode(ics))).not.toThrow();
    for (const l of lines) expect(l).not.toMatch(/�/);
    expect(foldLine('short')).toBe('short');
  });
});

describe('calendar views and reminders', () => {
  it('month grid starts on Monday and covers the month; week and day lists', () => {
    const g = monthGrid(2026, 11);
    expect(new Date(g[0]![0]!).getDay()).toBe(1);
    expect(g.flat().some((d) => new Date(d).getDate() === 31 && new Date(d).getMonth() === 11)).toBe(true);
    expect(weekDays(NOW).map((d) => new Date(d).getDate())).toEqual([30, 1, 2, 3, 4, 5, 6]);
    const items = [item({ id: 'a', start: at(4, 15) }), item({ id: 'b', start: at(4), allDay: true }), item({ id: 'c', start: at(6) }), item({ id: 'd', start: at(2), done: false }), item({ id: 'e', start: at(8), done: true })];
    expect(itemsOn(items, NOW).map((i) => i.id)).toEqual(['b', 'a']);
    expect(upcoming(items, NOW).map((i) => i.id)).toEqual(['b', 'a', 'c']);
  });

  it('reminds once, 15 minutes before a timed item and at 08:00 for an all-day one; done items never', () => {
    const t = item({ id: 't', start: at(4, 10, 10) });
    const d = item({ id: 'd', start: at(4), allDay: true });
    expect(reminderTime(t)).toBe(at(4, 9, 55));
    expect(reminderTime(d)).toBe(at(4, 8));
    const already = new Set<string>();
    expect(dueReminders([t, d, item({ id: 'x', start: at(4, 10, 5), done: true })], NOW, already).map((i) => i.id)).toEqual(['t', 'd']);
    already.add('t'); already.add('d');
    expect(dueReminders([t, d], NOW, already)).toEqual([]);
    expect(dueReminders([item({ id: 'later', start: at(5, 12) })], NOW, new Set())).toEqual([]);
  });
});
