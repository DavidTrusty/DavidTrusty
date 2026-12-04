/**
 * Saved documents: meetings (and optionally conversations / media sessions) with their transcript
 * and, for meetings, the generated minutes. This is the one model shared by the library, the
 * editor, the minutes generator and the Word / PDF / text exporters.
 *
 * Honesty rules that the model encodes (see CLAUDE.md):
 *  - an empty string or empty list means "not stated in the meeting" — exporters print nothing or
 *    a "not stated" label, they never fill a gap;
 *  - `recommendations` are the assistant's suggestions and are always kept apart from what was
 *    actually decided;
 *  - a line marked `uncertain` was unclear speech and is shown as such.
 */

export interface TranscriptLine {
  /** unix ms when the words were heard */
  at: number;
  /** optional speaker label typed by the user ("" = none). Never guessed. */
  speaker: string;
  /** original words as recognised */
  src: string;
  srcLang: string;
  /** translation ("" if translation failed) */
  text: string;
  tgtLang: string;
  uncertain?: boolean;
  /** the user corrected this line by hand */
  edited?: boolean;
  /**
   * Diarisation label from the recogniser ("1", "2"…), when the engine provides one. It is NOT an
   * identity: names are assigned by the user through `SavedDoc.speakers`.
   */
  speakerId?: string;
  /** the user marked this line as an important moment */
  bookmarked?: boolean;
  /** the user's note on this line */
  note?: string;
}

export interface ActionItem {
  task: string;
  /** "" = no responsible person was stated */
  owner: string;
  /** "" = no deadline was stated */
  deadline: string;
}

/** Minutes generated after the meeting, all in Khmer. Every list may be empty. */
export interface Minutes {
  summary: string;
  objectives: string[];
  keyPoints: string[];
  statements: string[];
  decisions: string[];
  agreements: string[];
  actions: ActionItem[];
  unresolved: string[];
  followUps: string[];
  /** suggestions by the assistant — NOT decisions of the meeting */
  recommendations: string[];
  generatedAt: number;
  /** which translation provider wrote them */
  provider: string;
}

export type DocKind =
  | 'meeting' | 'conversation' | 'media'
  | 'camera' // a translated photo / screenshot (text only, the image is not kept unless the user saves it)
  | 'audio' // a translated voice message or audio file
  | 'text' // a translated text
  | 'assistant' // a saved AI assistant answer
  | 'moments' // bookmarked moments collected from sessions
  | 'note' // the user's own note
  | 'report'; // a generated report (briefing, multi-meeting)

export interface SavedDoc {
  id: string;
  kind: DocKind;
  title: string;
  startedAt: number;
  endedAt: number | null;
  location: string;
  participants: string[];
  /** the user's own notes */
  notes: string;
  /** confidential documents never leave the device except to approved providers */
  confidential: boolean;
  favourite: boolean;
  lines: TranscriptLine[];
  minutes: Minutes | null;
  updatedAt: number;
  // ---- 3.0 (all optional, so 2.x documents stay valid) ----
  /** folder path, "" = top level (e.g. "Ministry/2026") */
  folder?: string;
  tags?: string[];
  /** in the recycle bin since this time; null/absent = not deleted */
  deletedAt?: number | null;
  /** names the user gave to diarised speakers: { "1": "លោក ក — ប្រធាន" } */
  speakers?: Record<string, string>;
  /** earlier versions, newest first (kept on every edit that changes text or minutes) */
  versions?: DocVersion[];
  /** increases on every local change; used by sync to detect conflicts */
  rev?: number;
  /** sync: false = never leaves this device (default for confidential); true = may sync */
  syncAllowed?: boolean;
  /** free text body for kinds without transcript lines (text, assistant, note, report) */
  body?: string;
  /** for 'camera' / 'audio' / 'text': the original language detected */
  srcLang?: string;
  /** reading position for read-aloud (paragraph index) */
  readPos?: number;
}

/** A snapshot kept so an edit can be undone. */
export interface DocVersion {
  at: number;
  title: string;
  lines: TranscriptLine[];
  minutes: Minutes | null;
  notes: string;
  body?: string;
}

/** What goes into an exported document. */
export type Template =
  | 'khmer' // complete Khmer translated transcript
  | 'bilingual' // original + Khmer side by side
  | 'summary' // executive summary only
  | 'minutes' // professional meeting minutes
  | 'actions' // action-item report
  | 'custom'; // the sections the user ticked

export type Section =
  | 'details' | 'summary' | 'objectives' | 'keyPoints' | 'statements' | 'decisions' | 'agreements'
  | 'actions' | 'unresolved' | 'followUps' | 'recommendations' | 'notes' | 'transcriptKhmer' | 'transcriptBilingual' | 'speakers';

export const TEMPLATE_SECTIONS: Record<Exclude<Template, 'custom'>, Section[]> = {
  khmer: ['details', 'transcriptKhmer'],
  bilingual: ['details', 'transcriptBilingual'],
  summary: ['details', 'summary', 'keyPoints', 'decisions'],
  minutes: ['details', 'summary', 'objectives', 'keyPoints', 'statements', 'decisions', 'agreements', 'actions', 'unresolved', 'followUps', 'recommendations', 'notes'],
  actions: ['details', 'actions', 'followUps'],
};

/** Every word the exporters print comes from here (the app passes its Khmer or English strings). */
export interface DocLabels {
  date: string; time: string; duration: string; location: string; participants: string; minutesUnit: string;
  summary: string; objectives: string; keyPoints: string; statements: string; decisions: string; agreements: string;
  actions: string; task: string; owner: string; deadline: string; unresolved: string; followUps: string;
  recommendations: string;
  /** printed under the recommendations heading: these are suggestions, not decisions */
  recommendationsNote: string;
  notes: string; transcript: string; original: string; translation: string;
  notStated: string; unclear: string; confidential: string; page: string;
  /** printed at the end: produced by automatic translation, to be checked */
  disclaimer: string;
  templateNames: Record<Template, string>;
}

export interface ExportOptions {
  template: Template;
  /** only for template 'custom' */
  sections?: Section[];
  labels: DocLabels;
  /**
   * Optional organisation line(s) the user typed for the top of the page. Nothing is printed when
   * empty: the app never invents a letterhead, a logo or an approval.
   */
  header?: string;
}

/** A document as a flat list of blocks, so Word, PDF/HTML and text stay identical in content. */
export type Block =
  | { t: 'header'; text: string }
  | { t: 'title'; text: string }
  | { t: 'badge'; text: string }
  | { t: 'meta'; rows: [string, string][] }
  | { t: 'h'; text: string }
  | { t: 'note'; text: string }
  | { t: 'p'; text: string }
  | { t: 'bullets'; items: string[] }
  | { t: 'table'; head: string[]; rows: string[][] }
  | { t: 'line'; time: string; speaker: string; text: string; sub?: string; uncertain?: boolean }
  | { t: 'footnote'; text: string };
