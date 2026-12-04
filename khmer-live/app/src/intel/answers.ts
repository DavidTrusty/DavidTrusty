import type { SavedDoc } from '../docs/model';
import { dmy, hm } from './dates';
import { periodRange, locateLine, type Filters, type HitField, type Period } from './retrieve';
import { intelStrings, type IntelLang } from './strings';
import { tokenize } from './text';

/**
 * Common meeting questions answered DIRECTLY from the saved minutes — no AI, no guessing.
 *
 * Recognised (Khmer or English; simple keyword rules, checked in this order):
 *   owner      «នរណា / អ្នកណា … ទទួលខុសត្រូវ», "who is responsible / in charge / will"
 *   deadline   «កាលបរិច្ឆេទកំណត់ / ថ្ងៃផុតកំណត់ / ពេលណា», "deadline / due / by when"
 *   unresolved «មិនទាន់ដោះស្រាយ / បញ្ហានៅសល់ / ចំណុចមិនច្បាស់», "unresolved / open issues / outstanding / pending"
 *   summary    «សង្ខេប», "summarise / summary / recap / overview"
 *   actions    «ការងារត្រូវធ្វើ / កិច្ចការ», "action items / tasks / to-do"
 *   decisions  «សម្រេច / ឯកភាព / ព្រមព្រៀង», "decide / decision / agreed / resolved"
 * The period comes from the question («ថ្ងៃនេះ», «ម្សិលមិញ», «សប្តាហ៍នេះ», «សប្តាហ៍មុន», «ខែនេះ»,
 * "today", "yesterday", "this week", "last week", "this month"; «ចុងក្រោយ» / "last meeting" = the
 * most recent meeting) or from the screen's filters.
 *
 * Every item in an answer is a statement copied from the minutes, with its meeting, date and a
 * link. When nothing matches, the answer says so («មិនមានព័ត៌មាននេះ…»). A question that is not one
 * of these returns null: the screen then searches the transcripts and may ask the AI with the
 * search results as its only material.
 */

export type Intent = 'owner' | 'deadline' | 'unresolved' | 'summary' | 'actions' | 'decisions';

export interface Source {
  docId: string;
  docTitle: string;
  meetingAt: number;
  /** transcript line to open (closest line to the minutes item, when one clearly matches) */
  lineIndex?: number;
  at?: number;
  field: HitField;
  confidential: boolean;
}

export interface AnswerItem {
  /** the statement exactly as in the minutes */
  text: string;
  owner?: string;
  deadline?: string;
  source: Source;
}

export interface StructuredAnswer {
  intent: Intent;
  found: boolean;
  /** readable answer (for the bubble, read-aloud, copy and save) */
  text: string;
  items: AnswerItem[];
  /** the period the answer covers */
  period: Period;
}

const RULES: [Intent, RegExp][] = [
  ['owner', /នរណា|អ្នកណា|ទទួលខុសត្រូវ|ទទួលបន្ទុក|\bwho\b.*\b(responsible|in charge|owner|will|handles?|assigned)\b|\bresponsible\b|\bin charge\b/i],
  ['deadline', /កាលបរិច្ឆេទកំណត់|ថ្ងៃផុតកំណត់|ផុតកំណត់|ពេលណា|ថ្ងៃណា|\bdeadlines?\b|\bdue\b|\bby when\b|\bwhen\b.*\b(finish|complete|done|submit)/i],
  ['unresolved', /មិនទាន់ដោះស្រាយ|មិនទាន់សម្រេច|បញ្ហានៅសល់|នៅសល់|ចំណុចមិនច្បាស់|\bunresolved\b|\bopen (issues?|questions?|points?)\b|\boutstanding\b|\bpending\b|\bnot (yet )?(resolved|decided)\b/i],
  ['summary', /សង្ខេប|\bsummar(y|ise|ize)\b|\brecap\b|\boverview\b/i],
  ['actions', /ការងារត្រូវធ្វើ|កិច្ចការ|សកម្មភាព|\baction items?\b|\btasks?\b|\bto-?dos?\b/i],
  ['decisions', /សម្រេច|ឯកភាព|ព្រមព្រៀង|អនុម័ត|\bdecid(e|ed)\b|\bdecisions?\b|\bagreed\b|\bagreements?\b|\bresolved\b|\bapproved\b/i],
];

const PERIODS: [Period, RegExp][] = [
  ['yesterday', /ម្សិលមិញ|\byesterday\b/i],
  ['today', /ថ្ងៃនេះ|\btoday\b/i],
  ['lastWeek', /សប្តាហ៍មុន|អាទិត្យមុន|\blast week\b|\bprevious week\b/i],
  ['thisWeek', /សប្តាហ៍នេះ|អាទិត្យនេះ|\bthis week\b/i],
  ['thisMonth', /ខែនេះ|\bthis month\b/i],
];
const LATEST = /ចុងក្រោយ|ថ្មីៗបំផុត|\blast meeting\b|\blatest meeting\b|\bmost recent\b/i;

export function classify(question: string): Intent | null {
  for (const [intent, re] of RULES) if (re.test(question)) return intent;
  return null;
}

export function periodOf(question: string): Period | null {
  for (const [p, re] of PERIODS) if (re.test(question)) return p;
  return null;
}

/** Words of the question that name a topic (everything except question words, period words and intent words). */
const NOISE = /តើ|នរណា|អ្នកណា|ជាអ្នក|ទទួលខុសត្រូវ|ទទួលបន្ទុក|កាលបរិច្ឆេទកំណត់|ថ្ងៃផុតកំណត់|ផុតកំណត់|ពេលណា|ថ្ងៃណា|មិនទាន់ដោះស្រាយ|មិនទាន់សម្រេច|បញ្ហា|សង្ខេប|កិច្ចប្រជុំ|ម្សិលមិញ|ថ្ងៃនេះ|សប្តាហ៍នេះ|សប្តាហ៍មុន|ខែនេះ|ការងារនេះ|ការងារ|ទាំងអស់|បានសម្រេច|សម្រេច|អ្វីខ្លះ|ចុងក្រោយ|\b(who|is|are|the|responsible|for|in|charge|of|when|deadline|due|what|was|were|decided|decision|decisions|meeting|meetings|yesterday|today|this|last|week|month|please|summari[sz]e|summary|unresolved|issues?|open|still|tasks?|action|items?|all|by|task|work|agreed)\b/gi;
export function topicWords(question: string): string[] {
  return tokenize(question.replace(NOISE, ' '));
}

interface Opts { now?: number; lang?: IntelLang; filters?: Filters }

/** Meetings in scope: not deleted, have minutes, inside the period / filters. Newest first. */
function scope(docs: SavedDoc[], period: Period, latest: boolean, f: Filters, now: number): SavedDoc[] {
  const [from, to] = periodRange(period, now, { from: f.from, to: f.to });
  let list = docs.filter((d) => !d.deletedAt && d.minutes && d.startedAt >= from && d.startedAt < to && (!f.docIds?.length || f.docIds.includes(d.id)));
  if (f.participant?.trim()) {
    const p = f.participant.trim().toLowerCase();
    list = list.filter((d) => d.participants.some((x) => x.toLowerCase().includes(p)) || Object.values(d.speakers ?? {}).some((x) => x.toLowerCase().includes(p)) || d.lines.some((l) => l.speaker.toLowerCase().includes(p)));
  }
  list.sort((a, b) => b.startedAt - a.startedAt);
  return latest ? list.slice(0, 1) : list;
}

function src(d: SavedDoc, field: HitField, text: string): Source {
  const lineIndex = text && d.lines.length ? locateLine(d, text) : undefined;
  return { docId: d.id, docTitle: d.title, meetingAt: d.startedAt, field, confidential: !!d.confidential, ...(lineIndex !== undefined ? { lineIndex, at: d.lines[lineIndex]!.at } : {}) };
}

/** Keep items about the topic when the question names one; otherwise keep all. */
function onTopic<T extends { text: string; owner?: string }>(items: T[], topic: string[]): T[] {
  if (!topic.length) return items;
  return items.filter((i) => { const t = new Set(tokenize(`${i.text} ${i.owner ?? ''}`)); return topic.some((w) => t.has(w)); });
}

export function sourceLabel(s: Source): string { return `${s.docTitle} · ${dmy(s.meetingAt)}${s.at ? ' ' + hm(s.at) : ''}`; }

/**
 * Answer a question from the saved minutes, or null when the question is not one of the common
 * kinds (then retrieval / the AI takes over).
 */
export function answerFromMinutes(docs: SavedDoc[], question: string, opts: Opts = {}): StructuredAnswer | null {
  const intent = classify(question);
  if (!intent) return null;
  const now = opts.now ?? Date.now();
  const s = intelStrings[opts.lang ?? 'km'];
  const f = opts.filters ?? {};
  const period = periodOf(question) ?? f.period ?? (intent === 'summary' ? 'thisWeek' : 'any');
  const meetings = scope(docs, period, LATEST.test(question), f, now);
  const topic = [...topicWords(question), ...(f.keywords?.trim() ? tokenize(f.keywords) : [])];
  const items: AnswerItem[] = [];
  for (const d of meetings) {
    const m = d.minutes!;
    if (intent === 'decisions') {
      for (const t of m.decisions) items.push({ text: t, source: src(d, 'decision', t) });
      for (const t of m.agreements) items.push({ text: t, source: src(d, 'agreement', t) });
    } else if (intent === 'unresolved') {
      for (const t of m.unresolved) items.push({ text: t, source: src(d, 'unresolved', t) });
    } else if (intent === 'summary') {
      items.push({ text: m.summary.trim(), source: src(d, 'summary', '') });
    } else {
      for (const a of m.actions) {
        if (intent === 'owner' && !a.owner.trim()) continue;
        if (intent === 'deadline' && !a.deadline.trim()) continue;
        items.push({ text: a.task, owner: a.owner, deadline: a.deadline, source: src(d, 'action', a.task) });
      }
    }
  }
  const kept = intent === 'summary' ? items.filter((i) => i.text) : onTopic(items, topic);
  const found = kept.length > 0;
  const notFound = intent === 'owner' ? s.s_noOwnerFound : intent === 'deadline' ? s.s_noDeadlineFound : s.a_notFound;
  const head = { decisions: s.s_decisions, unresolved: s.s_unresolved, summary: s.s_summary, actions: s.s_actions, owner: s.s_owner, deadline: s.s_deadline }[intent];
  const lines = kept.map((i) => {
    const extra = intent === 'owner' || intent === 'actions' || intent === 'deadline'
      ? ` — ${s.s_owner}: ${i.owner?.trim() || s.s_notStated}; ${s.s_deadline}: ${i.deadline?.trim() || s.s_notStated}`
      : '';
    const label = intent === 'decisions' && i.source.field === 'agreement' ? `(${s.s_agreements}) ` : '';
    return intent === 'summary' ? `• ${i.source.docTitle} (${dmy(i.source.meetingAt)}): ${i.text}` : `• ${label}${i.text}${extra} [${i.source.docTitle}, ${dmy(i.source.meetingAt)}]`;
  });
  return { intent, found, period, items: kept, text: found ? `${head}:\n${lines.join('\n')}` : notFound };
}
