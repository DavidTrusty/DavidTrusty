import type { CalendarItem } from './model';

/**
 * iCalendar (RFC 5545) export, so items can be added to the phone's own calendar app, which can
 * then remind the user even when Khmer Live is closed.
 *
 *  - UTF-8, CRLF line ends; lines longer than 75 octets are folded (CRLF + space) without ever
 *    cutting a multi-byte character;
 *  - TEXT values escape backslash, semicolon, comma and new lines;
 *  - all-day items use VALUE=DATE (DTEND = the next day, exclusive); timed items are written in UTC;
 *  - every item is a VEVENT (phone calendars ignore VTODO) with a display alarm: 30 minutes before a
 *    timed item, 09:00 the day before an all-day one. Completed tasks are left out.
 */

const enc = new TextEncoder();
const pad = (n: number, w = 2) => String(n).padStart(w, '0');

export function escapeText(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r\n|\r|\n/g, '\\n');
}

/** Fold one content line to at most 75 octets per physical line. */
export function foldLine(line: string): string {
  if (enc.encode(line).length <= 75) return line;
  const out: string[] = [];
  let cur = '', size = 0, limit = 75;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    if (size + n > limit) { out.push(cur); cur = ''; size = 0; limit = 74; } // continuation lines start with a space
    cur += ch; size += n;
  }
  out.push(cur);
  return out.join('\r\n ');
}

const utc = (at: number) => { const d = new Date(at); return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`; };
const date = (at: number) => { const d = new Date(at); return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`; };
const nextDay = (at: number) => { const d = new Date(at); d.setDate(d.getDate() + 1); return d.getTime(); };

export function toIcs(items: CalendarItem[], opts: { now?: number; name?: string; includeDone?: boolean } = {}): string {
  const now = opts.now ?? Date.now();
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Khmer Live//Calendar 3.0//KM', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
  if (opts.name) lines.push('X-WR-CALNAME:' + escapeText(opts.name));
  for (const i of items) {
    if (i.done && !opts.includeDone) continue;
    lines.push('BEGIN:VEVENT', `UID:${i.id.replace(/[^\w.-]/g, '')}@khmer-live`, `DTSTAMP:${utc(now)}`);
    if (i.allDay) {
      lines.push(`DTSTART;VALUE=DATE:${date(i.start)}`, `DTEND;VALUE=DATE:${date(i.end !== undefined && i.end > i.start ? nextDay(i.end - 1) : nextDay(i.start))}`);
    } else {
      lines.push(`DTSTART:${utc(i.start)}`, `DTEND:${utc(i.end ?? i.start + (i.kind === 'event' ? 3_600_000 : 1_800_000))}`);
    }
    lines.push('SUMMARY:' + escapeText(i.title));
    if (i.notes.trim()) lines.push('DESCRIPTION:' + escapeText(i.notes));
    lines.push('CATEGORIES:' + i.kind.toUpperCase());
    lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + escapeText(i.title), `TRIGGER:${i.allDay ? '-PT15H' : '-PT30M'}`, 'END:VALARM');
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(foldLine).join('\r\n') + '\r\n';
}
