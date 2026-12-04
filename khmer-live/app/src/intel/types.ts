/**
 * Shared types for meeting intelligence (briefings, multi-meeting reports). Produced by
 * app/src/intel (deterministic aggregation of saved minutes, optional AI summary) and turned into
 * documents by app/src/docs/reports.ts.
 *
 * Every item points back to the meeting it came from. Nothing in a briefing is written without a
 * source, except `aiSummary`, which is always labelled as AI-written.
 */
export interface BriefingItem {
  text: string;
  docId: string;
  docTitle: string;
  /** the meeting's start time (unix ms) */
  meetingAt: number;
  /** only if stated in the minutes */
  owner?: string;
  /** only if stated in the minutes (as written) */
  deadline?: string;
  /** parsed deadline (unix ms) when the written deadline could be read as a date */
  deadlineAt?: number;
}

export interface Briefing {
  kind: 'daily' | 'weekly' | 'monthly' | 'selection';
  title: string;
  from: number;
  to: number;
  generatedAt: number;
  meetings: { id: string; title: string; startedAt: number; location: string; confidential: boolean }[];
  decisions: BriefingItem[];
  agreements: BriefingItem[];
  actions: BriefingItem[];
  /** actions whose parsed deadline lies in the next 14 days, soonest first */
  upcoming: BriefingItem[];
  unresolved: BriefingItem[];
  followUps: BriefingItem[];
  /** optional, written by an AI model from the items above; always shown as AI-written */
  aiSummary?: string;
  aiProvider?: string;
}
