import type { SavedDoc } from '../docs/model';
import type { Api } from '../engine/phpProviders';
import type { SpendMode } from '../core/protocol';
import { addDays, dmy, longDate, parseDeadline, startOfDay } from './dates';
import { periodRange } from './retrieve';
import { intelStrings, type IntelLang, type IntelStrings } from './strings';
import type { Briefing, BriefingItem } from './types';
import { askAssistant, type Snippet } from './assistant';

/**
 * Daily / weekly / monthly briefings: a deterministic aggregation of what the saved minutes say.
 * Every item is copied from the minutes with its meeting; nothing is added, merged or reworded.
 * Owners and deadlines appear only as written. A deadline that names one complete date is also
 * parsed (`deadlineAt`) so it can appear under "upcoming"; one that cannot be read stays as text.
 *
 * Only the optional `aiSummary` is written by a model (through assistant.php, with the briefing
 * items as its only material), and the screen always labels it as AI-written.
 */

export const UPCOMING_DAYS = 14;

export function briefingRange(kind: Briefing['kind'], now = Date.now()): [number, number] {
  if (kind === 'daily') return periodRange('today', now);
  if (kind === 'weekly') return periodRange('thisWeek', now);
  if (kind === 'monthly') return periodRange('thisMonth', now);
  return [-Infinity, Infinity];
}

function titleFor(kind: Briefing['kind'], from: number, to: number, s: IntelStrings, lang: IntelLang): string {
  const name = { daily: s.b_titleDaily, weekly: s.b_titleWeekly, monthly: s.b_titleMonthly, selection: s.b_titleSelection }[kind];
  if (kind === 'daily') return `${name} — ${longDate(from, lang)}`;
  if (!Number.isFinite(from) || !Number.isFinite(to)) return name;
  return `${name} — ${dmy(from)} – ${dmy(addDays(to, -1))}`;
}

const isMeeting = (d: SavedDoc) => !d.deletedAt && (d.kind === 'meeting' || !!d.minutes);

/**
 * Build a briefing from saved documents.
 *  - meetings, decisions, agreements, actions, unresolved, follow-ups: from meetings that STARTED in [from, to)
 *    (for kind 'selection' pass the selected documents and ±Infinity);
 *  - upcoming: actions from ALL the documents passed whose written deadline parses to a date within
 *    the next 14 days from `now` (today included), soonest first — a deadline set last month for
 *    next week belongs in today's briefing.
 */
export function buildBriefing(docs: SavedDoc[], kind: Briefing['kind'], from: number, to: number, opts: { now?: number; lang?: IntelLang; title?: string } = {}): Briefing {
  const now = opts.now ?? Date.now();
  const lang = opts.lang ?? 'km';
  const s = intelStrings[lang];
  const all = docs.filter(isMeeting);
  const inRange = all.filter((d) => d.startedAt >= from && d.startedAt < to).sort((a, b) => a.startedAt - b.startedAt);
  const item = (d: SavedDoc, text: string, extra: Partial<BriefingItem> = {}): BriefingItem => ({ text, docId: d.id, docTitle: d.title, meetingAt: d.startedAt, ...extra });
  const action = (d: SavedDoc, a: { task: string; owner: string; deadline: string }): BriefingItem => {
    const deadlineAt = parseDeadline(a.deadline);
    return item(d, a.task, { ...(a.owner.trim() ? { owner: a.owner } : {}), ...(a.deadline.trim() ? { deadline: a.deadline } : {}), ...(deadlineAt !== undefined ? { deadlineAt } : {}) });
  };
  const list = (k: 'decisions' | 'agreements' | 'unresolved' | 'followUps') => inRange.flatMap((d) => (d.minutes?.[k] ?? []).filter((t) => t.trim()).map((t) => item(d, t)));
  const today = startOfDay(now), until = addDays(today, UPCOMING_DAYS + 1);
  const upcoming = all
    .flatMap((d) => (d.minutes?.actions ?? []).filter((a) => a.task.trim()).map((a) => action(d, a)))
    .filter((i) => i.deadlineAt !== undefined && i.deadlineAt >= today && i.deadlineAt < until)
    .sort((a, b) => a.deadlineAt! - b.deadlineAt! || a.meetingAt - b.meetingAt);
  return {
    kind,
    title: opts.title ?? titleFor(kind, from, to, s, lang),
    from, to, generatedAt: now,
    meetings: inRange.map((d) => ({ id: d.id, title: d.title, startedAt: d.startedAt, location: d.location, confidential: !!d.confidential })),
    decisions: list('decisions'),
    agreements: list('agreements'),
    actions: inRange.flatMap((d) => (d.minutes?.actions ?? []).filter((a) => a.task.trim()).map((a) => action(d, a))),
    upcoming,
    unresolved: list('unresolved'),
    followUps: list('followUps'),
  };
}

/** True when any meeting behind the briefing (including those behind upcoming deadlines) is confidential. */
export function briefingConfidential(b: Briefing, docs: SavedDoc[]): boolean {
  const ids = new Set([...b.meetings.map((m) => m.id), ...b.upcoming.map((u) => u.docId)]);
  return docs.some((d) => ids.has(d.id) && d.confidential);
}

export interface BriefingSection { key: string; heading: string; lines: string[] }

/** The briefing as headed sections of plain lines (screen, read-aloud, share text). */
export function briefingSections(b: Briefing, lang: IntelLang = 'km'): BriefingSection[] {
  const s = intelStrings[lang];
  const who = (i: BriefingItem) => (i.owner || i.deadline ? ` — ${s.s_owner}: ${i.owner ?? s.s_notStated}; ${s.s_deadline}: ${i.deadline ?? s.s_notStated}` : '');
  const from = (i: BriefingItem) => ` (${i.docTitle}, ${dmy(i.meetingAt)})`;
  const out: BriefingSection[] = [];
  if (b.aiSummary) out.push({ key: 'ai', heading: `${s.b_aiSummary} (${s.a_aiWritten})`, lines: [b.aiSummary] });
  out.push({ key: 'meetings', heading: s.b_meetings, lines: b.meetings.map((m) => `${m.title} — ${dmy(m.startedAt)}${m.location ? ', ' + m.location : ''}`) });
  out.push({ key: 'decisions', heading: s.s_decisions, lines: b.decisions.map((i) => i.text + from(i)) });
  out.push({ key: 'agreements', heading: s.s_agreements, lines: b.agreements.map((i) => i.text + from(i)) });
  out.push({ key: 'actions', heading: s.s_actions, lines: b.actions.map((i) => i.text + who(i) + from(i)) });
  out.push({ key: 'upcoming', heading: s.b_upcoming, lines: b.upcoming.map((i) => `${dmy(i.deadlineAt!)}: ${i.text}${i.owner ? ` — ${i.owner}` : ''}${from(i)}`) });
  out.push({ key: 'unresolved', heading: s.s_unresolved, lines: b.unresolved.map((i) => i.text + from(i)) });
  out.push({ key: 'followUps', heading: s.b_followUps, lines: b.followUps.map((i) => i.text + from(i)) });
  return out;
}

export function briefingText(b: Briefing, lang: IntelLang = 'km'): string {
  const s = intelStrings[lang];
  return [b.title, '', ...briefingSections(b, lang).flatMap((sec) => [sec.heading, ...(sec.lines.length ? sec.lines.map((l) => '• ' + l) : ['• ' + s.b_none]), ''])].join('\n').trim();
}

/** The briefing items as numbered snippets for the AI summary (at most 30). */
export function briefingSnippets(b: Briefing, lang: IntelLang = 'km'): Snippet[] {
  const s = intelStrings[lang];
  const rows: [string, BriefingItem][] = [
    ...b.decisions.map((i) => [s.s_decisions, i] as [string, BriefingItem]),
    ...b.agreements.map((i) => [s.s_agreements, i] as [string, BriefingItem]),
    ...b.actions.map((i) => [s.s_actions, i] as [string, BriefingItem]),
    ...b.unresolved.map((i) => [s.s_unresolved, i] as [string, BriefingItem]),
    ...b.followUps.map((i) => [s.b_followUps, i] as [string, BriefingItem]),
  ];
  return rows.slice(0, 30).map(([label, i], n) => ({
    id: `S${n + 1}`, docTitle: i.docTitle, date: dmy(i.meetingAt),
    text: `${label}: ${i.text}${i.owner ? ` (${s.s_owner}: ${i.owner})` : ''}${i.deadline ? ` (${s.s_deadline}: ${i.deadline})` : ''}`,
  }));
}

/** Optional AI paragraph. Returns the briefing with `aiSummary` / `aiProvider` set. Throws ApiError on refusal. */
export async function addAiSummary(api: Api, b: Briefing, opts: { spend: SpendMode; glossary: string; lang: IntelLang; confidential: boolean }): Promise<Briefing> {
  const snippets = briefingSnippets(b, opts.lang);
  if (!snippets.length) return b;
  const q = opts.lang === 'km'
    ? 'សូមសរសេរកថាខណ្ឌសង្ខេបខ្លីមួយ (3-5 ប្រយោគ) ពីធាតុទាំងនេះ។ កុំបន្ថែមអ្វីដែលមិនមាននៅក្នុងធាតុ។'
    : 'Write one short summary paragraph (3-5 sentences) of these items. Do not add anything that is not in them.';
  const r = await askAssistant(api, { messages: [{ role: 'user', content: q }], snippets, mode: 'memory', spend: opts.spend, confidential: opts.confidential, glossary: opts.glossary, lang: opts.lang });
  if (r.notFound || !r.answer.trim()) return b;
  return { ...b, aiSummary: r.answer, aiProvider: r.provider };
}
