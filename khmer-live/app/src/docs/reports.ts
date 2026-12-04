/**
 * Report documents: briefings (daily / weekly / monthly / a selection of meetings, see
 * intel/types.ts) and a report combining several meetings. Both produce the same `Block[]` as a
 * single meeting, so Word, PDF, HTML and text exports work unchanged.
 *
 * Honesty rules (CLAUDE.md rule 14):
 *  - every item carries its source: the meeting's title and date;
 *  - an action without an owner or a deadline prints `notStated`, never a default;
 *  - an empty list prints `none`;
 *  - the optional AI summary is headed and introduced as AI-written, with the provider when known;
 *  - the automatic-translation disclaimer ends every report.
 */
import type { Briefing, BriefingItem } from '../intel/types';
import type { Block, DocLabels, SavedDoc, Section } from './model';
import { buildBlocks, formatDate, formatTime } from './blocks';
import type { BuildEnv, DocSection } from './blocks';
import { colon } from './labels';

export interface BriefingLabels {
  kindNames: Record<Briefing['kind'], string>;
  /** heading of a report combining several meetings */
  multiTitle: string;
  period: string;
  generated: string;
  meetings: string;
  meetingCount: string;
  date: string;
  time: string;
  title: string;
  location: string;
  decisions: string;
  agreements: string;
  actions: string;
  task: string;
  owner: string;
  deadline: string;
  /** "Source" (the meeting an item comes from) */
  source: string;
  upcoming: string;
  unresolved: string;
  followUps: string;
  aiSummary: string;
  /** printed under the AI summary heading */
  aiWritten: string;
  aiProvider: string;
  notStated: string;
  /** an empty list */
  none: string;
  confidential: string;
  /** heading before the combined lists of a multi-meeting report */
  combined: string;
  disclaimer: string;
}

export const BRIEFING_LABELS_KM: BriefingLabels = {
  kindNames: { daily: 'សេចក្តីសង្ខេបប្រចាំថ្ងៃ', weekly: 'សេចក្តីសង្ខេបប្រចាំសប្តាហ៍', monthly: 'សេចក្តីសង្ខេបប្រចាំខែ', selection: 'សេចក្តីសង្ខេបកិច្ចប្រជុំដែលបានជ្រើស' },
  multiTitle: 'របាយការណ៍រួមនៃកិច្ចប្រជុំ',
  period: 'រយៈពេល',
  generated: 'រៀបចំនៅ',
  meetings: 'កិច្ចប្រជុំ',
  meetingCount: 'ចំនួនកិច្ចប្រជុំ',
  date: 'កាលបរិច្ឆេទ',
  time: 'ម៉ោង',
  title: 'ប្រធានបទ',
  location: 'ទីកន្លែង',
  decisions: 'សេចក្តីសម្រេច',
  agreements: 'ចំណុចដែលបានឯកភាព',
  actions: 'កិច្ចការត្រូវអនុវត្ត',
  task: 'កិច្ចការ',
  owner: 'អ្នកទទួលខុសត្រូវ',
  deadline: 'កាលកំណត់',
  source: 'ប្រភព',
  upcoming: 'កាលកំណត់ខាងមុខ (១៤ ថ្ងៃ)',
  unresolved: 'បញ្ហាមិនទាន់ដោះស្រាយ',
  followUps: 'កិច្ចការតាមដាន',
  aiSummary: 'សេចក្តីសង្ខេបដោយ AI',
  aiWritten: 'ផ្នែកនេះសរសេរដោយកម្មវិធីបញ្ញាសិប្បនិម្មិត (AI) ពីចំណុចខាងក្រោម។ វាអាចមានកំហុស សូមផ្ទៀងផ្ទាត់ជាមួយប្រភព។',
  aiProvider: 'សរសេរដោយ',
  notStated: 'មិនបានបញ្ជាក់',
  none: 'គ្មាន',
  confidential: 'សម្ងាត់',
  combined: 'សរុបពីគ្រប់កិច្ចប្រជុំ',
  disclaimer: 'ឯកសារនេះរៀបចំដោយការបកប្រែស្វ័យប្រវត្តិ។ សូមពិនិត្យផ្ទៀងផ្ទាត់ជាមួយអ្នកចូលរួម មុននឹងប្រើប្រាស់ជាផ្លូវការ។',
};

export const BRIEFING_LABELS_EN: BriefingLabels = {
  kindNames: { daily: 'Daily briefing', weekly: 'Weekly briefing', monthly: 'Monthly briefing', selection: 'Briefing on selected meetings' },
  multiTitle: 'Combined meeting report',
  period: 'Period',
  generated: 'Prepared',
  meetings: 'Meetings',
  meetingCount: 'Number of meetings',
  date: 'Date',
  time: 'Time',
  title: 'Title',
  location: 'Location',
  decisions: 'Decisions',
  agreements: 'Agreements',
  actions: 'Action items',
  task: 'Task',
  owner: 'Responsible',
  deadline: 'Deadline',
  source: 'Source',
  upcoming: 'Upcoming deadlines (14 days)',
  unresolved: 'Unresolved issues',
  followUps: 'Follow-up',
  aiSummary: 'AI summary',
  aiWritten: 'This part was written by an AI model from the items below. It may contain mistakes; check it against the sources.',
  aiProvider: 'Written by',
  notStated: 'Not stated',
  none: 'None',
  confidential: 'CONFIDENTIAL',
  combined: 'Across all meetings',
  disclaimer: 'Produced by automatic translation. Please check it with the participants before official use.',
};

const clean = (s: string | undefined | null) => (s ?? '').trim();

export interface ReportOptions {
  /** organisation line(s) the user typed; nothing is printed when empty */
  header?: string;
}

// ---- briefing ----

/** Briefing → blocks. See the rules at the top of this file. */
export function buildBriefingBlocks(b: Briefing, labels: BriefingLabels, env: BuildEnv & ReportOptions = {}): Block[] {
  const L = labels;
  const tz = env.tzOffsetMinutes;
  const out: Block[] = [];
  const src = (i: { docTitle: string; meetingAt: number }) => `${clean(i.docTitle) || L.notStated}, ${formatDate(i.meetingAt, tz)}`;
  const withSource = (i: BriefingItem) => `${clean(i.text)} (${L.source}${colon(L.source)}${src(i)})`;

  const header = clean(env.header);
  if (header) out.push({ t: 'header', text: header });
  out.push({ t: 'title', text: clean(b.title) || L.kindNames[b.kind] });
  if (b.meetings.some((m) => m.confidential)) out.push({ t: 'badge', text: L.confidential });

  const rows: [string, string][] = [];
  if (Number.isFinite(b.from) && Number.isFinite(b.to) && b.to > b.from) {
    // `to` is exclusive (the first moment after the period)
    const last = formatDate(b.to - 1, tz);
    const first = formatDate(b.from, tz);
    rows.push([L.period, first === last ? first : `${first} – ${last}`]);
  }
  rows.push([L.meetingCount, String(b.meetings.length)]);
  rows.push([L.generated, `${formatDate(b.generatedAt, tz)} ${formatTime(b.generatedAt, tz)}`]);
  out.push({ t: 'meta', rows });

  out.push({ t: 'h', text: L.meetings });
  if (!b.meetings.length) out.push({ t: 'note', text: L.none });
  else {
    out.push({
      t: 'table',
      head: [L.title, L.date, L.location],
      rows: [...b.meetings]
        .sort((x, y) => x.startedAt - y.startedAt)
        .map((m) => [
          (clean(m.title) || L.notStated) + (m.confidential ? ` [${L.confidential}]` : ''),
          `${formatDate(m.startedAt, tz)} ${formatTime(m.startedAt, tz)}`,
          clean(m.location) || L.notStated,
        ]),
    });
  }

  const summary = clean(b.aiSummary);
  if (summary) {
    out.push({ t: 'h', text: L.aiSummary });
    const provider = clean(b.aiProvider);
    out.push({ t: 'note', text: L.aiWritten + (provider ? ` ${L.aiProvider}${colon(L.aiProvider)}${provider}` : '') });
    for (const p of summary.split(/\n+/).map(clean).filter(Boolean)) out.push({ t: 'p', text: p });
  }

  const list = (heading: string, items: BriefingItem[]) => {
    out.push({ t: 'h', text: heading });
    const kept = items.filter((i) => clean(i.text));
    out.push(kept.length ? { t: 'bullets', items: kept.map(withSource) } : { t: 'note', text: L.none });
  };
  /** the deadline as written; for upcoming items also the date it was read as */
  const deadline = (i: BriefingItem, withDate: boolean) => {
    const written = clean(i.deadline);
    const date = i.deadlineAt != null ? formatDate(i.deadlineAt, tz) : '';
    if (!written) return date || L.notStated;
    return withDate && date && date !== written ? `${written} (${date})` : written;
  };
  const actionTable = (heading: string, items: BriefingItem[], withDate: boolean) => {
    out.push({ t: 'h', text: heading });
    const kept = items.filter((i) => clean(i.text));
    if (!kept.length) { out.push({ t: 'note', text: L.none }); return; }
    out.push({ t: 'table', head: [L.task, L.owner, L.deadline, L.source], rows: kept.map((i) => [clean(i.text), clean(i.owner) || L.notStated, deadline(i, withDate), src(i)]) });
  };

  list(L.decisions, b.decisions);
  list(L.agreements, b.agreements);
  actionTable(L.actions, b.actions, false);
  actionTable(L.upcoming, b.upcoming, true);
  list(L.unresolved, b.unresolved);
  list(L.followUps, b.followUps);

  out.push({ t: 'footnote', text: L.disclaimer });
  return out;
}

// ---- several meetings in one report ----

export interface MultiMeetingOptions extends ReportOptions {
  /** the words of a single meeting document (details, minutes headings…) */
  labels: DocLabels;
  /** report-level words (title, source, combined lists) */
  report: BriefingLabels;
  /** report title; default `report.multiTitle` */
  title?: string;
  /**
   * What to print for each meeting; default: details and every minutes section except the
   * assistant's recommendations (those stay with each meeting only when asked for).
   */
  sections?: (Section | DocSection)[];
  env?: BuildEnv;
}

const DEFAULT_MULTI: Section[] = ['details', 'summary', 'keyPoints', 'decisions', 'agreements', 'actions', 'unresolved', 'followUps'];

/**
 * Several saved meetings → one report: for each meeting (oldest first) its own title, details and
 * minutes sections; then the decisions, agreements, actions and unresolved issues of all of them,
 * each with its source.
 */
export function buildMultiMeetingBlocks(docs: SavedDoc[], opts: MultiMeetingOptions): Block[] {
  const L = opts.labels;
  const R = opts.report;
  const tz = opts.env?.tzOffsetMinutes;
  const sorted = [...docs].sort((a, b) => a.startedAt - b.startedAt);
  const out: Block[] = [];

  const header = clean(opts.header);
  if (header) out.push({ t: 'header', text: header });
  out.push({ t: 'title', text: clean(opts.title) || R.multiTitle });
  if (sorted.some((d) => d.confidential)) out.push({ t: 'badge', text: R.confidential });

  const rows: [string, string][] = [];
  if (sorted.length) {
    const first = formatDate(sorted[0].startedAt, tz);
    const last = formatDate(sorted[sorted.length - 1].startedAt, tz);
    rows.push([R.period, first === last ? first : `${first} – ${last}`]);
  }
  rows.push([R.meetingCount, String(sorted.length)]);
  out.push({ t: 'meta', rows });

  const sections = (opts.sections ?? DEFAULT_MULTI) as Section[];
  sorted.forEach((doc, n) => {
    const one = buildBlocks(doc, { template: 'custom', sections, labels: L }, opts.env ?? {});
    for (const b of one) {
      if (b.t === 'header' || b.t === 'footnote') continue;
      if (b.t === 'title') out.push({ t: 'title', text: `${n + 1}. ${b.text}` });
      else out.push(b);
    }
  });

  if (sorted.length > 1) {
    const src = (d: SavedDoc) => `${clean(d.title) || R.notStated}, ${formatDate(d.startedAt, tz)}`;
    const gather = (key: 'decisions' | 'agreements' | 'unresolved' | 'followUps') =>
      sorted.flatMap((d) => (d.minutes?.[key] ?? []).map(clean).filter(Boolean).map((t) => `${t} (${R.source}${colon(R.source)}${src(d)})`));
    out.push({ t: 'title', text: R.combined });
    for (const [heading, key] of [[R.decisions, 'decisions'], [R.agreements, 'agreements']] as const) {
      out.push({ t: 'h', text: heading });
      const items = gather(key);
      out.push(items.length ? { t: 'bullets', items } : { t: 'note', text: R.none });
    }
    out.push({ t: 'h', text: R.actions });
    const actions = sorted.flatMap((d) =>
      (d.minutes?.actions ?? []).filter((a) => clean(a.task)).map((a) => [clean(a.task), clean(a.owner) || R.notStated, clean(a.deadline) || R.notStated, src(d)]),
    );
    out.push(actions.length ? { t: 'table', head: [R.task, R.owner, R.deadline, R.source], rows: actions } : { t: 'note', text: R.none });
    for (const [heading, key] of [[R.unresolved, 'unresolved'], [R.followUps, 'followUps']] as const) {
      out.push({ t: 'h', text: heading });
      const items = gather(key);
      out.push(items.length ? { t: 'bullets', items } : { t: 'note', text: R.none });
    }
  }

  out.push({ t: 'footnote', text: L.disclaimer });
  return out;
}
