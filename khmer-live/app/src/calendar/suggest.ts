import type { SavedDoc } from '../docs/model';
import { findDates, isTentative, parseDeadline } from '../intel/dates';
import { locateLine } from '../intel/retrieve';
import { newItemId, type CalendarItem } from './model';

/**
 * POSSIBLE calendar items found in saved meetings. They are only suggestions: nothing is created
 * until the user opens one, checks or edits the title and date, and confirms it.
 *
 * Sources:
 *  - action items whose deadline is stated (kind 'deadline'; the date is filled in only when the
 *    deadline names one complete date, otherwise the user must enter it);
 *  - follow-ups that name a date (kind 'task');
 *  - transcript lines that mention a meeting together with a date (kind 'event').
 * Wording such as «ប្រហែល», «អាច», "maybe", "tentatively" marks a suggestion `tentative`; a tentative
 * suggestion can only be confirmed with `reviewed: true` (the screen asks the user to check it).
 */
export interface Suggestion {
  /** stable: same meeting + same source → same id (so a dismissed suggestion stays dismissed) */
  id: string;
  title: string;
  kind: CalendarItem['kind'];
  /** proposed date (local midnight), when it could be read */
  start?: number;
  allDay: boolean;
  tentative: boolean;
  /** the words in the meeting it came from, exactly as saved */
  sourceText: string;
  docId: string;
  docTitle: string;
  meetingAt: number;
  lineIndex?: number;
}

const MEETING_WORDS = /ប្រជុំ|ជួបពិភាក្សា|សិក្ខាសាលា|\bmeeting\b|\bmeet\b|\bworkshop\b|\bsession\b|\bréunion\b/i;

export function suggestItems(docs: SavedDoc[], opts: { exclude?: Iterable<string> } = {}): Suggestion[] {
  const skip = new Set(opts.exclude ?? []);
  const out: Suggestion[] = [];
  const push = (s: Suggestion) => { if (!skip.has(s.id)) out.push(s); };
  for (const d of docs) {
    if (d.deletedAt) continue;
    const base = { docId: d.id, docTitle: d.title, meetingAt: d.startedAt, allDay: true };
    const line = (text: string) => { const i = d.lines.length ? locateLine(d, text) : undefined; return i !== undefined ? { lineIndex: i } : {}; };
    d.minutes?.actions.forEach((a, i) => {
      if (!a.task.trim() || !a.deadline.trim()) return;
      const start = parseDeadline(a.deadline);
      const sourceText = `${a.task}${a.owner ? ` — ${a.owner}` : ''} — ${a.deadline}`;
      push({ ...base, id: `sug:${d.id}:action:${i}`, title: a.task, kind: 'deadline', ...(start !== undefined ? { start } : {}), tentative: isTentative(`${a.task} ${a.deadline}`), sourceText, ...line(a.task) });
    });
    d.minutes?.followUps.forEach((t, i) => {
      const dates = findDates(t);
      if (dates.length === 0) return;
      push({ ...base, id: `sug:${d.id}:follow:${i}`, title: t, kind: 'task', ...(dates.length === 1 ? { start: dates[0]!.at } : {}), tentative: isTentative(t), sourceText: t, ...line(t) });
    });
    d.lines.forEach((l, i) => {
      const words = `${l.text} ${l.src}`;
      if (!MEETING_WORDS.test(words)) return;
      const dates = findDates(l.text).length ? findDates(l.text) : findDates(l.src);
      if (dates.length === 0) return;
      const text = l.text || l.src;
      push({ ...base, id: `sug:${d.id}:line:${i}`, title: text.slice(0, 120), kind: 'event', ...(dates.length === 1 ? { start: dates[0]!.at } : {}), tentative: isTentative(words), sourceText: text, lineIndex: i });
    });
  }
  return out;
}

export interface Confirmation {
  title: string;
  start: number;
  allDay: boolean;
  end?: number;
  notes?: string;
  kind?: CalendarItem['kind'];
  /** the user looked at a tentative suggestion and confirmed the date anyway */
  reviewed?: boolean;
}

/**
 * Turn a suggestion into a calendar item — ONLY with the values the user confirmed. Refuses a
 * missing title or date, and a tentative suggestion that was not explicitly reviewed.
 */
export function confirmSuggestion(s: Suggestion, c: Confirmation, now = Date.now()): CalendarItem {
  if (!c || !c.title?.trim()) throw new Error('title required');
  if (typeof c.start !== 'number' || !Number.isFinite(c.start)) throw new Error('date required');
  if (s.tentative && c.reviewed !== true) throw new Error('tentative suggestion must be reviewed');
  return {
    id: newItemId(), title: c.title.trim(), kind: c.kind ?? s.kind, start: c.start, ...(c.end !== undefined ? { end: c.end } : {}),
    allDay: c.allDay, done: false, notes: c.notes ?? s.sourceText, docId: s.docId, ...(s.lineIndex !== undefined ? { lineIndex: s.lineIndex } : {}),
    createdFrom: 'suggestion', createdAt: now, suggestionId: s.id,
  };
}
