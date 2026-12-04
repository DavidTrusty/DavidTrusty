import type { Library } from '../docs/library';
import { listItems, type CalendarItem } from './model';

/**
 * In-app reminders through the browser's Notification API — ONLY while the app is open. A web app
 * cannot wake itself up to remind the user when it is closed: that needs a push server (not
 * available on shared PHP hosting without the owner's setup) or the phone's own calendar (.ics
 * export). The Android / iOS shells may add native reminders later.
 *
 * Timed items remind 15 minutes before; all-day items once, at or after 08:00 on their day.
 */
export const LEAD_MS = 15 * 60_000;

export function reminderTime(i: CalendarItem): number {
  if (!i.allDay) return i.start - LEAD_MS;
  const d = new Date(i.start); d.setHours(8, 0, 0, 0); return d.getTime();
}

/** Items whose reminder time has come (within the last 12 hours) and that were not reminded yet. */
export function dueReminders(items: CalendarItem[], now: number, already: Set<string>): CalendarItem[] {
  return items.filter((i) => !i.done && !already.has(i.id) && reminderTime(i) <= now && reminderTime(i) > now - 12 * 3_600_000);
}

type NotificationCtor = { permission: string; requestPermission(): Promise<string>; new (title: string, o?: { body?: string; tag?: string }): unknown };
const N = (): NotificationCtor | null => (globalThis as { Notification?: NotificationCtor }).Notification ?? null;

export const notificationsSupported = () => !!N();
export const notificationsAllowed = () => N()?.permission === 'granted';

/** Must be called from a tap. */
export async function askNotificationPermission(): Promise<boolean> {
  const n = N();
  if (!n) return false;
  try { return (await n.requestPermission()) === 'granted'; } catch { return false; }
}

/** Check every minute while the app is open. Returns a stop function. */
export function startReminders(lib: Library, title: string, everyMs = 60_000): () => void {
  const done = new Set<string>();
  const tick = async () => {
    const n = N();
    if (!n || n.permission !== 'granted') return;
    for (const i of dueReminders(await listItems(lib), Date.now(), done)) {
      done.add(i.id);
      try { new n(title, { body: i.title, tag: 'kl-cal-' + i.id }); } catch { /* some mobile browsers only allow service-worker notifications */ }
    }
  };
  void tick();
  const t = setInterval(() => void tick(), everyMs);
  return () => clearInterval(t);
}
