import type { Library } from '../docs/library';

/**
 * Calendar items and tasks, stored as encrypted records `cal:<id>` in the same on-device library as
 * the documents (AES-GCM, device key). Nothing is stored on the server.
 */
export interface CalendarItem {
  id: string;
  title: string;
  kind: 'event' | 'deadline' | 'task';
  /** unix ms; for all-day items local midnight of that day */
  start: number;
  end?: number;
  allDay: boolean;
  done: boolean;
  notes: string;
  /** the meeting it came from, if any */
  docId?: string;
  lineIndex?: number;
  createdFrom: 'manual' | 'suggestion';
  createdAt: number;
  /** id of the suggestion it was confirmed from (so the suggestion is not offered again) */
  suggestionId?: string;
}

const PREFIX = 'cal:';
const DISMISSED = 'cal-meta:dismissed';

export function newItemId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/** Validates the shape before anything is stored. */
export function isValidItem(i: Partial<CalendarItem>): i is CalendarItem {
  return typeof i.id === 'string' && !!i.id && typeof i.title === 'string' && !!i.title.trim()
    && (i.kind === 'event' || i.kind === 'deadline' || i.kind === 'task')
    && typeof i.start === 'number' && Number.isFinite(i.start)
    && (i.end === undefined || (typeof i.end === 'number' && i.end >= i.start))
    && typeof i.allDay === 'boolean' && typeof i.done === 'boolean';
}

export async function listItems(lib: Library): Promise<CalendarItem[]> {
  return (await lib.listRecords<CalendarItem>(PREFIX)).map((r) => r.value).filter((v) => isValidItem(v)).sort((a, b) => a.start - b.start);
}

export async function saveItem(lib: Library, item: CalendarItem): Promise<void> {
  if (!isValidItem(item)) throw new Error('invalid calendar item');
  await lib.putRecord(PREFIX + item.id, { ...item, title: item.title.trim() });
}

export async function deleteItem(lib: Library, id: string): Promise<void> {
  await lib.removeRecord(PREFIX + id);
}

export async function dismissedSuggestions(lib: Library): Promise<string[]> {
  return (await lib.getRecord<string[]>(DISMISSED)) ?? [];
}

export async function dismissSuggestion(lib: Library, id: string): Promise<void> {
  const d = await dismissedSuggestions(lib);
  if (!d.includes(id)) await lib.putRecord(DISMISSED, [...d, id].slice(-2000));
}
