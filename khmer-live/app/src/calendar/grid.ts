import { addDays, startOfDay } from '../intel/dates';
import type { CalendarItem } from './model';

/** Month grid: weeks (Monday first) of local-midnight days covering the month. */
export function monthGrid(year: number, month: number): number[][] {
  const first = new Date(year, month, 1).getTime();
  const dow = (new Date(first).getDay() + 6) % 7;
  let day = addDays(first, -dow);
  const weeks: number[][] = [];
  do {
    const w: number[] = [];
    for (let i = 0; i < 7; i++) { w.push(day); day = addDays(day, 1); }
    weeks.push(w);
  } while (new Date(day).getMonth() === month);
  return weeks;
}

/** The 7 days (Monday first) of the week containing `at`. */
export function weekDays(at: number): number[] {
  const d = startOfDay(at);
  const monday = addDays(d, -((new Date(d).getDay() + 6) % 7));
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

/** Items on a given local day (all-day spans included). */
export function itemsOn(items: CalendarItem[], day: number): CalendarItem[] {
  const a = startOfDay(day), b = addDays(a, 1);
  return items.filter((i) => { const end = i.end ?? i.start; return i.start < b && end >= a; }).sort((x, y) => Number(y.allDay) - Number(x.allDay) || x.start - y.start);
}

/** Not-done items from today on, soonest first. */
export function upcoming(items: CalendarItem[], now = Date.now(), limit = 50): CalendarItem[] {
  const today = startOfDay(now);
  return items.filter((i) => !i.done && (i.end ?? i.start) >= today).sort((a, b) => a.start - b.start).slice(0, limit);
}
