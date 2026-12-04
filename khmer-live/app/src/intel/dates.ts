import { latinDigits } from './text';

/**
 * Reading a written deadline ("15/01/2027", "ថ្ងៃទី 15 ខែមករា ឆ្នាំ 2027", "January 15, 2027") as a
 * calendar date. Strict on purpose: a deadline is only turned into a date when the text names ONE
 * complete date (day, month AND year). Anything else — no year, a two-digit year, two different
 * dates, "next week", "soon" — stays unparsed and is still shown exactly as written.
 *
 * Numeric dates are read day-first (dd/mm/yyyy), the convention in Cambodia. ISO yyyy-mm-dd is also
 * accepted. The result is local midnight of that day (unix ms).
 */

export const KM_MONTHS = ['មករា', 'កុម្ភៈ', 'មីនា', 'មេសា', 'ឧសភា', 'មិថុនា', 'កក្កដា', 'សីហា', 'កញ្ញា', 'តុលា', 'វិច្ឆិកា', 'ធ្នូ'];
export const KM_WEEKDAYS = ['អាទិត្យ', 'ច័ន្ទ', 'អង្គារ', 'ពុធ', 'ព្រហស្បតិ៍', 'សុក្រ', 'សៅរ៍'];
const EN_MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

function monthIndex(word: string): number {
  const w = word.toLowerCase().replace(/\.$/, '');
  const km = KM_MONTHS.findIndex((m) => m === w || m.replace('ៈ', '') === w.replace('ៈ', ''));
  if (km >= 0) return km;
  return w.length >= 3 ? EN_MONTHS.findIndex((m) => m.startsWith(w)) : -1;
}

function make(y: number, m: number, d: number): number | null {
  if (y < 1900 || y > 2200 || m < 0 || m > 11 || d < 1 || d > 31) return null;
  const dt = new Date(y, m, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== m || dt.getDate() !== d) return null; // 31/02 etc.
  return dt.getTime();
}

const KM_MONTH_RE = KM_MONTHS.map((m) => m.replace('ៈ', 'ៈ?')).join('|');
const EN_MONTH_RE = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?';

/** All complete dates written in a text, in order of appearance (duplicates removed). */
export function findDates(text: string): { at: number; index: number; raw: string }[] {
  const s = latinDigits(text.normalize('NFC'));
  const found: { at: number; index: number; raw: string }[] = [];
  const add = (at: number | null, index: number, raw: string) => { if (at !== null) found.push({ at, index, raw }); };
  const patterns: [RegExp, (m: RegExpExecArray) => number | null][] = [
    // ISO 2027-01-15
    [/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/g, (m) => make(+m[1]!, +m[2]! - 1, +m[3]!)],
    // 15/01/2027, 15-01-2027, 15.01.2027 (day first)
    [/(?<![\d/.-])(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?![\d/.-])/g, (m) => make(+m[3]!, +m[2]! - 1, +m[1]!)],
    // ថ្ងៃទី 15 ខែមករា ឆ្នាំ 2027 / 15 មករា 2027
    [new RegExp(`(?:ថ្ងៃទី\\s*)?(\\d{1,2})\\s*(?:ខែ\\s*)?(${KM_MONTH_RE})\\s*(?:ឆ្នាំ\\s*)?(\\d{4})`, 'g'), (m) => make(+m[3]!, monthIndex(m[2]!), +m[1]!)],
    // 15 January 2027, 15th of Jan 2027
    [new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${EN_MONTH_RE})\\s*,?\\s*(\\d{4})\\b`, 'gi'), (m) => make(+m[3]!, monthIndex(m[2]!), +m[1]!)],
    // January 15, 2027
    [new RegExp(`\\b(${EN_MONTH_RE})\\s+(\\d{1,2})(?:st|nd|rd|th)?\\s*,?\\s*(\\d{4})\\b`, 'gi'), (m) => make(+m[3]!, monthIndex(m[1]!), +m[2]!)],
  ];
  for (const [re, fn] of patterns) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(s))) add(fn(m), m.index, m[0]);
  }
  found.sort((a, b) => a.index - b.index);
  const seen = new Set<number>();
  return found.filter((f) => (seen.has(f.at) ? false : (seen.add(f.at), true)));
}

/**
 * The date a written deadline names, or undefined when it cannot be read as exactly one complete
 * date. Never guesses a year or a relative day.
 */
export function parseDeadline(text: string): number | undefined {
  if (!text || !text.trim()) return undefined;
  const d = findDates(text);
  return d.length === 1 ? d[0]!.at : undefined;
}

/** Words that make a date tentative: the item is never confirmed without the user. */
export const TENTATIVE = /ប្រហែល|ប្រហែលជា|អាច|មិនទាន់ច្បាស់|គ្រោងថា|\bmaybe\b|\bperhaps\b|\bpossibly\b|\bmight\b|\bmay be\b|\btentative(?:ly)?\b|\bto be confirmed\b|\btbc\b|\bprobably\b/i;
export const isTentative = (text: string) => TENTATIVE.test(text);

const pad = (n: number) => String(n).padStart(2, '0');
export const ymd = (at: number) => { const d = new Date(at); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
export const dmy = (at: number) => { const d = new Date(at); return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`; };
export const hm = (at: number) => { const d = new Date(at); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
export const startOfDay = (at: number) => { const d = new Date(at); d.setHours(0, 0, 0, 0); return d.getTime(); };
export const addDays = (at: number, n: number) => { const d = new Date(at); d.setDate(d.getDate() + n); return d.getTime(); };

/** Long date with Khmer or English month names: "15 មករា 2027" / "15 January 2027". */
export function longDate(at: number, lang: 'km' | 'en'): string {
  const d = new Date(at);
  const month = lang === 'km' ? KM_MONTHS[d.getMonth()] : EN_MONTHS[d.getMonth()]!.replace(/^./, (c) => c.toUpperCase());
  return lang === 'km' ? `ថ្ងៃ${KM_WEEKDAYS[d.getDay()]} ទី ${d.getDate()} ខែ${month} ឆ្នាំ ${d.getFullYear()}` : `${d.getDate()} ${month} ${d.getFullYear()}`;
}

const EN_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const monthName = (m: number, lang: 'km' | 'en') => (lang === 'km' ? KM_MONTHS[m]! : EN_MONTHS[m]!.replace(/^./, (c) => c.toUpperCase()));
export const weekdayName = (d: number, lang: 'km' | 'en') => (lang === 'km' ? KM_WEEKDAYS[d]! : EN_WEEKDAYS[d]!);
