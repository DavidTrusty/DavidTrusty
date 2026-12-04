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
 *  - the document ends with the `disclaimer`;
 *  - speaker names are only the user's: `doc.speakers[line.speakerId]`, else the typed
 *    `line.speaker`, else the recogniser's number ("Speaker 2") — never a guessed identity;
 *  - text written by an AI model (assistant answers) is labelled as such.
 *
 * Kinds: meeting, conversation, media and audio follow the chosen template (transcript, minutes…);
 * camera and text print the original and the translation; assistant prints question and answer;
 * moments prints the bookmarked lines with the user's notes; note and report print their body.
 */
import type { Block, ExportOptions, Minutes, SavedDoc, Section, TranscriptLine } from './model';
import { TEMPLATE_SECTIONS } from './model';
import { colon, kindLabelsFor } from './labels';
import type { KindLabels } from './labels';

export interface BuildEnv {
  /**
   * Offset of the wall clock to print, in minutes EAST of UTC (Phnom Penh = 420). Default: the
   * device's own local time at each timestamp. Tests pass a fixed value.
   */
  tzOffsetMinutes?: number;
  /** words for the 3.0 kinds; default: the Khmer or English set matching `labels` */
  kindLabels?: KindLabels;
}

/**
 * Sections a custom template may tick. 'speakers' (statements grouped by speaker) is accepted
 * here even before `Section` in model.ts lists it.
 */
export type DocSection = Section | 'speakers';

/** How a saved assistant reply keeps question and answer in `SavedDoc.body`. */
export const ASSISTANT_SEPARATOR = '\n---\n';
export function assistantBody(question: string, answer: string): string {
  return `${question.trim()}${ASSISTANT_SEPARATOR}${answer.trim()}`;
}
export function splitAssistantBody(body: string | undefined): { question: string; answer: string } {
  const text = (body ?? '').replace(/\r\n?/g, '\n');
  const m = /\n[ \t]*---[ \t]*\n/.exec(text);
  if (!m) return { question: '', answer: text.trim() };
  return { question: text.slice(0, m.index).trim(), answer: text.slice(m.index + m[0].length).trim() };
}

const BODY_KINDS = new Set<SavedDoc['kind']>(['camera', 'text', 'assistant', 'moments', 'note', 'report']);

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
export function sectionsFor(opts: ExportOptions): DocSection[] {
  const list: DocSection[] = opts.template === 'custom' ? opts.sections ?? [] : TEMPLATE_SECTIONS[opts.template];
  return list.filter((s, i) => list.indexOf(s) === i);
}

type ListSection = 'objectives' | 'keyPoints' | 'statements' | 'decisions' | 'agreements' | 'unresolved' | 'followUps';
const LIST_SECTIONS: ListSection[] = ['objectives', 'keyPoints', 'statements', 'decisions', 'agreements', 'unresolved', 'followUps'];
const isListSection = (s: DocSection): s is ListSection => (LIST_SECTIONS as DocSection[]).includes(s);

/** Text → paragraphs and bullet lists ("- ", "* ", "• " lines), blank lines ignored. */
export function textBlocks(text: string | undefined): Block[] {
  const out: Block[] = [];
  let bullets: string[] = [];
  const flush = () => { if (bullets.length) out.push({ t: 'bullets', items: bullets }); bullets = []; };
  for (const raw of (text ?? '').split(/\r\n?|\n/)) {
    const line = raw.trim();
    if (!line) { flush(); continue; }
    const m = /^(?:[-*•]|\d{1,2}[.)])\s+(.*)$/.exec(line);
    if (m && m[1].trim()) bullets.push(m[1].trim());
    else { flush(); out.push({ t: 'p', text: line }); }
  }
  flush();
  return out;
}

export function buildBlocks(doc: SavedDoc, opts: ExportOptions, env: BuildEnv = {}): Block[] {
  const L = opts.labels;
  const K = env.kindLabels ?? kindLabelsFor(L);
  const tz = env.tzOffsetMinutes;
  const out: Block[] = [];

  const speakerOf = (line: TranscriptLine): string => {
    const id = clean(line.speakerId);
    const named = id ? clean(doc.speakers?.[id]) : '';
    return named || clean(line.speaker) || (id ? `${K.speaker} ${id}` : '');
  };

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
    const block: Block = { t: 'line', time: formatTime(line.at, tz), speaker: speakerOf(line), text };
    // the original goes underneath, unless it was already Khmer (nothing was translated)
    if (bilingual && khmer && src && src !== khmer) block.sub = src;
    if (line.uncertain) block.uncertain = true;
    return block;
  };

  const minutesSection = (s: DocSection, m: Minutes) => {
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

  const details = () => {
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
  };

  const userNotes = () => {
    // the user's own notes: printed as typed, nothing when there are none
    const paras = clean(doc.notes).split(/\n+/).map(clean).filter(Boolean);
    if (paras.length) {
      out.push({ t: 'h', text: L.notes });
      for (const p of paras) out.push({ t: 'p', text: p });
    }
  };

  /** statements grouped by speaker, in order of first appearance; lines without a speaker are left out */
  const speakers = () => {
    out.push({ t: 'h', text: K.speakers });
    const groups = new Map<string, string[]>();
    for (const line of doc.lines) {
      const who = speakerOf(line);
      if (!who) continue;
      const khmer = clean(line.text);
      const src = clean(line.src);
      let text = khmer || (src ? `[${L.original}] ${src}` : '');
      if (!text) continue;
      if (line.uncertain) text += ` [${L.unclear}]`;
      if (!groups.has(who)) groups.set(who, []);
      groups.get(who)!.push(`${formatTime(line.at, tz)} ${text}`);
    }
    if (!groups.size) { out.push({ t: 'note', text: L.notStated }); return; }
    for (const [who, items] of groups) {
      out.push({ t: 'p', text: `${who}${colon(L.date).trimEnd()}` });
      out.push({ t: 'bullets', items });
    }
  };

  if (BODY_KINDS.has(doc.kind)) {
    details();
    bodyKind();
    userNotes();
    out.push({ t: 'footnote', text: L.disclaimer });
    return out;
  }

  function bodyKind() {
    if (doc.kind === 'camera' || doc.kind === 'text') {
      const lines = doc.lines.filter((l) => clean(l.src) || clean(l.text));
      const original = lines.length ? lines.map((l) => clean(l.src)).filter(Boolean).join('\n') : '';
      const translation = lines.length
        ? lines.map((l) => clean(l.text) || (clean(l.src) ? `[${L.original}] ${clean(l.src)}` : '')).filter(Boolean).join('\n')
        : clean(doc.body);
      out.push({ t: 'h', text: L.original });
      const o = textBlocks(original);
      out.push(...(o.length ? o : [{ t: 'note', text: L.notStated } as Block]));
      out.push({ t: 'h', text: L.translation });
      const tr = textBlocks(translation);
      out.push(...(tr.length ? tr : [{ t: 'note', text: L.notStated } as Block]));
    } else if (doc.kind === 'assistant') {
      const { question, answer } = splitAssistantBody(doc.body);
      out.push({ t: 'h', text: K.question });
      const q = textBlocks(question);
      out.push(...(q.length ? q : [{ t: 'note', text: L.notStated } as Block]));
      out.push({ t: 'h', text: K.answer });
      out.push({ t: 'note', text: K.aiWritten });
      const a = textBlocks(answer);
      out.push(...(a.length ? a : [{ t: 'note', text: L.notStated } as Block]));
    } else if (doc.kind === 'moments') {
      out.push({ t: 'h', text: K.moments });
      if (!doc.lines.length) out.push({ t: 'note', text: L.notStated });
      for (const line of doc.lines) {
        out.push(lineBlock(line, true));
        if (clean(line.note)) out.push({ t: 'note', text: `${L.notes}${colon(L.notes)}${clean(line.note)}` });
      }
    } else {
      // note, report: the body as written
      const b = textBlocks(doc.body);
      if (b.length) { out.push({ t: 'h', text: K.content }); out.push(...b); }
    }
  }

  for (const s of sectionsFor(opts)) {
    if (s === 'details') {
      details();
    } else if (s === 'notes') {
      userNotes();
    } else if (s === 'speakers') {
      speakers();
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
