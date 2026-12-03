/**
 * SavedDoc + template → flat list of blocks. Word, HTML/PDF and plain text are all rendered from
 * this one list, so the three exports always have the same content.
 *
 * Honesty rules (see model.ts and CLAUDE.md):
 *  - nothing is invented: an empty field prints nothing, or the `notStated` label where a reader
 *    would otherwise wonder whether something was left out (an empty minutes list, an action
 *    without an owner or a deadline);
 *  - sections that come from the generated minutes are left out entirely when there are no minutes;
 *  - recommendations are always introduced by `recommendationsNote` (suggestions, not decisions);
 *  - a line whose translation failed shows the original words, flagged as original;
 *  - a line marked uncertain carries the `unclear` marker;
 *  - the document ends with the `disclaimer`.
 */
import type { Block, ExportOptions, Minutes, SavedDoc, Section, TranscriptLine } from './model';
import { TEMPLATE_SECTIONS } from './model';

export interface BuildEnv {
  /**
   * Offset of the wall clock to print, in minutes EAST of UTC (Phnom Penh = 420). Default: the
   * device's own local time at each timestamp. Tests pass a fixed value.
   */
  tzOffsetMinutes?: number;
}

const pad = (n: number) => String(n).padStart(2, '0');

function shifted(at: number, tz?: number): Date {
  const offset = tz ?? -new Date(at).getTimezoneOffset();
  return new Date(at + offset * 60_000);
}

/** dd/mm/yyyy */
export function formatDate(at: number, tzOffsetMinutes?: number): string {
  const d = shifted(at, tzOffsetMinutes);
  return `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
}

/** 24-hour HH:MM */
export function formatTime(at: number, tzOffsetMinutes?: number): string {
  const d = shifted(at, tzOffsetMinutes);
  return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

/** yyyy-mm-dd (file names) */
export function formatIsoDate(at: number, tzOffsetMinutes?: number): string {
  const d = shifted(at, tzOffsetMinutes);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

const clean = (s: string | undefined | null) => (s ?? '').trim();
const cleanList = (list: string[] | undefined | null) => (list ?? []).map(clean).filter(Boolean);

/** The sections a template prints, without duplicates, in the order given. */
export function sectionsFor(opts: ExportOptions): Section[] {
  const list = opts.template === 'custom' ? opts.sections ?? [] : TEMPLATE_SECTIONS[opts.template];
  return list.filter((s, i) => list.indexOf(s) === i);
}

type ListSection = 'objectives' | 'keyPoints' | 'statements' | 'decisions' | 'agreements' | 'unresolved' | 'followUps';
const LIST_SECTIONS: ListSection[] = ['objectives', 'keyPoints', 'statements', 'decisions', 'agreements', 'unresolved', 'followUps'];
const isListSection = (s: Section): s is ListSection => (LIST_SECTIONS as Section[]).includes(s);

export function buildBlocks(doc: SavedDoc, opts: ExportOptions, env: BuildEnv = {}): Block[] {
  const L = opts.labels;
  const tz = env.tzOffsetMinutes;
  const out: Block[] = [];

  const header = clean(opts.header);
  if (header) out.push({ t: 'header', text: header });
  out.push({ t: 'title', text: clean(doc.title) || L.templateNames[opts.template] });
  if (doc.confidential) out.push({ t: 'badge', text: L.confidential });

  const list = (heading: string, items: string[]) => {
    out.push({ t: 'h', text: heading });
    const kept = cleanList(items);
    out.push(kept.length ? { t: 'bullets', items: kept } : { t: 'note', text: L.notStated });
  };

  const transcript = (bilingual: boolean) => {
    out.push({ t: 'h', text: bilingual ? `${L.transcript} (${L.translation} / ${L.original})` : L.transcript });
    if (!doc.lines.length) { out.push({ t: 'note', text: L.notStated }); return; }
    for (const line of doc.lines) out.push(lineBlock(line, bilingual));
  };

  const lineBlock = (line: TranscriptLine, bilingual: boolean): Block => {
    const khmer = clean(line.text);
    const src = clean(line.src);
    // translation failed → the original words, flagged; never an empty line, never a guess
    let text = khmer || (src ? `[${L.original}] ${src}` : L.notStated);
    if (line.uncertain) text += ` [${L.unclear}]`;
    const block: Block = { t: 'line', time: formatTime(line.at, tz), speaker: clean(line.speaker), text };
    // the original goes underneath, unless it was already Khmer (nothing was translated)
    if (bilingual && khmer && src && src !== khmer) block.sub = src;
    if (line.uncertain) block.uncertain = true;
    return block;
  };

  const minutesSection = (s: Section, m: Minutes) => {
    if (isListSection(s)) { list(L[s], m[s]); return; }
    if (s === 'summary') {
      out.push({ t: 'h', text: L.summary });
      const paras = clean(m.summary).split(/\n+/).map(clean).filter(Boolean);
      if (!paras.length) out.push({ t: 'note', text: L.notStated });
      for (const p of paras) out.push({ t: 'p', text: p });
    } else if (s === 'actions') {
      out.push({ t: 'h', text: L.actions });
      const rows = (m.actions ?? [])
        .filter((a) => clean(a.task))
        .map((a) => [clean(a.task), clean(a.owner) || L.notStated, clean(a.deadline) || L.notStated]);
      out.push(rows.length ? { t: 'table', head: [L.task, L.owner, L.deadline], rows } : { t: 'note', text: L.notStated });
    } else if (s === 'recommendations') {
      out.push({ t: 'h', text: L.recommendations });
      out.push({ t: 'note', text: L.recommendationsNote });
      const kept = cleanList(m.recommendations);
      out.push(kept.length ? { t: 'bullets', items: kept } : { t: 'note', text: L.notStated });
    }
  };

  for (const s of sectionsFor(opts)) {
    if (s === 'details') {
      const rows: [string, string][] = [];
      rows.push([L.date, formatDate(doc.startedAt, tz)]);
      const start = formatTime(doc.startedAt, tz);
      const ended = doc.endedAt != null && doc.endedAt >= doc.startedAt ? doc.endedAt : null;
      rows.push([L.time, ended != null ? `${start} – ${formatTime(ended, tz)}` : start]);
      if (ended != null) rows.push([L.duration, `${Math.round((ended - doc.startedAt) / 60_000)} ${L.minutesUnit}`]);
      if (clean(doc.location)) rows.push([L.location, clean(doc.location)]);
      const people = cleanList(doc.participants);
      if (people.length) rows.push([L.participants, people.join(', ')]);
      out.push({ t: 'meta', rows });
    } else if (s === 'notes') {
      // the user's own notes: printed as typed, nothing when there are none
      const paras = clean(doc.notes).split(/\n+/).map(clean).filter(Boolean);
      if (paras.length) {
        out.push({ t: 'h', text: L.notes });
        for (const p of paras) out.push({ t: 'p', text: p });
      }
    } else if (s === 'transcriptKhmer') {
      transcript(false);
    } else if (s === 'transcriptBilingual') {
      transcript(true);
    } else if (doc.minutes) {
      minutesSection(s, doc.minutes);
    }
  }

  out.push({ t: 'footnote', text: L.disclaimer });
  return out;
}
