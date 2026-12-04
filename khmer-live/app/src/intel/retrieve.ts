import type { SavedDoc } from '../docs/model';
import { addDays, startOfDay } from './dates';
import { includesLoose, tokenize, type TokenizeOptions } from './text';

/**
 * Meeting memory: a small search engine over the DECRYPTED LOCAL library, run on the phone.
 * Nothing is sent anywhere to search. Only documents the user can see are indexed (the caller
 * passes `library.list()`, which already leaves out the recycle bin; deleted ones are skipped here
 * again for safety).
 *
 * Every searchable passage is one transcript line (Khmer translation + original words), one item of
 * the minutes (decision, agreement, action, unresolved issue, follow-up, key point, statement,
 * summary) or a meeting title. Passages are ranked with BM25 (k1 = 1.2, b = 0.75). Each hit keeps
 * where it came from, so every answer can show and open its source.
 *
 * The assistant's own recommendations in the minutes are NOT indexed: they are suggestions, not
 * something said in the meeting.
 */

export type HitField = 'title' | 'line' | 'summary' | 'decision' | 'agreement' | 'action' | 'unresolved' | 'followUp' | 'keyPoint' | 'statement';

export interface Hit {
  docId: string;
  docTitle: string;
  /** meeting start (unix ms) */
  meetingAt: number;
  /** for transcript lines: index in `doc.lines` */
  lineIndex?: number;
  /** when it was said (transcript line) or the meeting start (minutes items) */
  at: number;
  field: HitField;
  /** the Khmer text (or the only text) */
  text: string;
  /** the original words, for transcript lines */
  original?: string;
  /** speaker as named by the user, when known */
  speaker?: string;
  /** action items: as written in the minutes ("" = not stated) */
  owner?: string;
  deadline?: string;
  confidential: boolean;
  score: number;
}

export type Period = 'any' | 'today' | 'yesterday' | 'thisWeek' | 'lastWeek' | 'thisMonth' | 'custom';

export interface Filters {
  period?: Period;
  /** for period 'custom' (unix ms, inclusive / exclusive) */
  from?: number;
  to?: number;
  /** only these meetings */
  docIds?: string[];
  /** a participant or speaker name (part of it is enough) */
  participant?: string;
  /** topic or organisation words: a hit must contain at least one of them */
  keywords?: string;
  only?: 'decisions' | 'actions';
}

/** [from, to) of a period, in local time. Weeks start on Monday. */
export function periodRange(period: Period, now = Date.now(), custom?: { from?: number; to?: number }): [number, number] {
  const today = startOfDay(now);
  const dow = (new Date(today).getDay() + 6) % 7; // Monday = 0
  const monday = addDays(today, -dow);
  switch (period) {
    case 'today': return [today, addDays(today, 1)];
    case 'yesterday': return [addDays(today, -1), today];
    case 'thisWeek': return [monday, addDays(monday, 7)];
    case 'lastWeek': return [addDays(monday, -7), monday];
    case 'thisMonth': { const d = new Date(today); return [new Date(d.getFullYear(), d.getMonth(), 1).getTime(), new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime()]; }
    case 'custom': return [custom?.from ?? -Infinity, custom?.to ?? Infinity];
    default: return [-Infinity, Infinity];
  }
}

interface Passage { hit: Omit<Hit, 'score'>; tokens: string[] }

export interface MemoryIndex {
  passages: Passage[];
  df: Map<string, number>;
  avgLen: number;
  docs: Map<string, SavedDoc>;
  tok: TokenizeOptions;
}

/** Name of the speaker of a line: the typed label, or the name given to the diarised speaker. */
export function speakerOf(doc: SavedDoc, i: number): string {
  const l = doc.lines[i];
  if (!l) return '';
  return l.speaker || (l.speakerId ? doc.speakers?.[l.speakerId] ?? '' : '');
}

const MINUTES_FIELDS: [keyof NonNullable<SavedDoc['minutes']>, HitField][] = [
  ['decisions', 'decision'], ['agreements', 'agreement'], ['unresolved', 'unresolved'], ['followUps', 'followUp'], ['keyPoints', 'keyPoint'], ['statements', 'statement'],
];

/** Build the index. `tok` is for tests (e.g. `{ segmenter: null }` forces the bigram fallback). */
export function buildIndex(docs: SavedDoc[], tok: TokenizeOptions = {}): MemoryIndex {
  const passages: Passage[] = [];
  const map = new Map<string, SavedDoc>();
  for (const d of docs) {
    if (d.deletedAt) continue;
    map.set(d.id, d);
    const base = { docId: d.id, docTitle: d.title, meetingAt: d.startedAt, confidential: !!d.confidential };
    const add = (h: Omit<Hit, 'score' | keyof typeof base>, words: string) => {
      const tokens = tokenize(words, tok);
      if (tokens.length) passages.push({ hit: { ...base, ...h }, tokens });
    };
    add({ field: 'title', at: d.startedAt, text: d.title }, `${d.title} ${d.location} ${(d.tags ?? []).join(' ')}`);
    d.lines.forEach((l, i) => {
      const speaker = speakerOf(d, i);
      const text = l.text || l.src;
      if (!text.trim()) return;
      add({ field: 'line', lineIndex: i, at: l.at, text, original: l.text && l.src && l.src !== l.text ? l.src : undefined, speaker: speaker || undefined }, `${l.text} ${l.src} ${speaker}`);
    });
    const m = d.minutes;
    if (m) {
      if (m.summary.trim()) add({ field: 'summary', at: d.startedAt, text: m.summary }, m.summary);
      for (const [k, field] of MINUTES_FIELDS) for (const t of m[k] as string[]) if (t.trim()) add({ field, at: d.startedAt, text: t }, t);
      for (const a of m.actions) if (a.task.trim()) add({ field: 'action', at: d.startedAt, text: a.task, owner: a.owner, deadline: a.deadline }, `${a.task} ${a.owner} ${a.deadline}`);
    }
    if (d.kind !== 'meeting' && d.body?.trim()) add({ field: 'statement', at: d.startedAt, text: d.body.slice(0, 1500) }, d.body);
  }
  const df = new Map<string, number>();
  let total = 0;
  for (const p of passages) {
    total += p.tokens.length;
    for (const t of new Set(p.tokens)) df.set(t, (df.get(t) ?? 0) + 1);
  }
  return { passages, df, avgLen: passages.length ? total / passages.length : 1, docs: map, tok };
}

const K1 = 1.2, B = 0.75;

function bm25(idx: MemoryIndex, q: string[], p: Passage): number {
  const N = idx.passages.length;
  let s = 0;
  const tf = new Map<string, number>();
  for (const t of p.tokens) tf.set(t, (tf.get(t) ?? 0) + 1);
  for (const t of new Set(q)) {
    const f = tf.get(t);
    if (!f) continue;
    const n = idx.df.get(t) ?? 0;
    const idf = Math.log(1 + (N - n + 0.5) / (n + 0.5));
    s += idf * (f * (K1 + 1)) / (f + K1 * (1 - B + B * p.tokens.length / idx.avgLen));
  }
  return s;
}

/** Does this document involve the participant (listed, named speaker, or typed speaker)? */
function involves(doc: SavedDoc, who: string): boolean {
  return doc.participants.some((p) => includesLoose(p, who)) || Object.values(doc.speakers ?? {}).some((p) => includesLoose(p, who)) || doc.lines.some((l) => includesLoose(l.speaker, who));
}

/** Passages allowed by the filters (before ranking). */
function allowed(idx: MemoryIndex, p: Passage, f: Filters, range: [number, number], kw: string[]): boolean {
  const h = p.hit;
  if (h.meetingAt < range[0] || h.meetingAt >= range[1]) return false;
  if (f.docIds?.length && !f.docIds.includes(h.docId)) return false;
  if (f.only === 'decisions' && h.field !== 'decision' && h.field !== 'agreement') return false;
  if (f.only === 'actions' && h.field !== 'action') return false;
  if (f.participant?.trim()) {
    const doc = idx.docs.get(h.docId)!;
    if (!involves(doc, f.participant)) return false;
    if (h.field === 'line' && !(h.speaker && includesLoose(h.speaker, f.participant))) return false;
    if (h.field === 'action' && h.owner && !includesLoose(h.owner, f.participant) && !includesLoose(h.text, f.participant)) return false;
  }
  if (kw.length) {
    const set = new Set(p.tokens);
    const titleTokens = new Set(tokenize(h.docTitle, idx.tok));
    if (!kw.some((k) => set.has(k) || titleTokens.has(k))) return false;
  }
  return true;
}

/**
 * Search. With an empty query every passage in the filtered scope is returned (minutes items first,
 * then by time), which is how "decisions only — last week" lists everything.
 */
export function search(idx: MemoryIndex, query: string, f: Filters = {}, opts: { now?: number; limit?: number } = {}): Hit[] {
  const range = periodRange(f.period ?? 'any', opts.now, { from: f.from, to: f.to });
  const kw = f.keywords?.trim() ? tokenize(f.keywords, idx.tok) : [];
  const q = tokenize(query, idx.tok);
  const limit = opts.limit ?? 50;
  const scope = idx.passages.filter((p) => allowed(idx, p, f, range, kw));
  if (!q.length) {
    const rank = (h: Omit<Hit, 'score'>) => (h.field === 'title' ? 3 : h.field === 'line' ? 2 : 1);
    return scope
      .filter((p) => p.hit.field !== 'title')
      .sort((a, b) => rank(a.hit) - rank(b.hit) || b.hit.meetingAt - a.hit.meetingAt || a.hit.at - b.hit.at)
      .slice(0, limit)
      .map((p) => ({ ...p.hit, score: 0 }));
  }
  // a meeting whose title matches the question lifts its passages a little
  const titleScore = new Map<string, number>();
  for (const p of idx.passages) if (p.hit.field === 'title') titleScore.set(p.hit.docId, bm25(idx, q, p));
  const out: Hit[] = [];
  for (const p of scope) {
    const s = bm25(idx, q, p);
    if (s <= 0) continue;
    const boost = p.hit.field === 'title' ? 0 : 0.25 * (titleScore.get(p.hit.docId) ?? 0);
    const minutesBonus = p.hit.field === 'line' || p.hit.field === 'title' ? 1 : 1.15; // minutes items are already distilled
    out.push({ ...p.hit, score: s * minutesBonus + boost });
  }
  return out.sort((a, b) => b.score - a.score || b.meetingAt - a.meetingAt).slice(0, limit);
}

/** The transcript line of a document that best matches a text (to link a minutes item to the moment it was said). */
export function locateLine(doc: SavedDoc, text: string, tok: TokenizeOptions = {}): number | undefined {
  const idx = buildIndex([{ ...doc, minutes: null, title: '', location: '', tags: [] }], tok);
  const hits = search(idx, text, {}, { limit: 1 });
  const h = hits[0];
  const q = new Set(tokenize(text, tok));
  if (!h || h.lineIndex === undefined || q.size === 0) return undefined;
  // require real overlap: at least half of the item's words appear in the line
  const lt = new Set(tokenize(`${doc.lines[h.lineIndex]!.text} ${doc.lines[h.lineIndex]!.src}`, tok));
  let common = 0;
  for (const t of q) if (lt.has(t)) common++;
  return common / q.size >= 0.5 ? h.lineIndex : undefined;
}
