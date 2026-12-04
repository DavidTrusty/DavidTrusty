/**
 * Words for the 3.0 document kinds and the per-speaker section that `DocLabels` (model.ts) does not
 * have yet. Khmer and English sets; `kindLabelsFor` picks the set matching the DocLabels in use
 * when the caller passes none.
 */
import type { DocLabels } from './model';
import { hasKhmer } from './khmerBreak';

export interface KindLabels {
  /** "Speaker" — before a recogniser's speaker number that the user has not named */
  speaker: string;
  /** heading of the per-speaker statements section */
  speakers: string;
  question: string;
  answer: string;
  /** printed under the answer of a saved assistant reply */
  aiWritten: string;
  /** heading of a list of bookmarked moments */
  moments: string;
  /** heading of the text of a note or report */
  content: string;
  /** label before the provider/model name of AI-written text */
  aiProvider: string;
}

export const KIND_LABELS_KM: KindLabels = {
  speaker: 'អ្នកនិយាយ',
  speakers: 'សម្តីតាមអ្នកនិយាយ',
  question: 'សំណួរ',
  answer: 'ចម្លើយ',
  aiWritten: 'ចម្លើយនេះសរសេរដោយកម្មវិធីបញ្ញាសិប្បនិម្មិត (AI)។ វាអាចមានកំហុស សូមពិនិត្យមុនពេលប្រើ។',
  moments: 'ពេលវេលាសំខាន់ៗ',
  content: 'ខ្លឹមសារ',
  aiProvider: 'សរសេរដោយ',
};

export const KIND_LABELS_EN: KindLabels = {
  speaker: 'Speaker',
  speakers: 'Statements by speaker',
  question: 'Question',
  answer: 'Answer',
  aiWritten: 'This answer was written by an AI model. It may contain mistakes; check it before use.',
  moments: 'Important moments',
  content: 'Content',
  aiProvider: 'Written by',
};

export function kindLabelsFor(labels: DocLabels): KindLabels {
  return hasKhmer(labels.date + labels.page) ? KIND_LABELS_KM : KIND_LABELS_EN;
}

/** "label: " in the document's language (Khmer uses ៖) */
export function colon(sample: string): string {
  return hasKhmer(sample) ? '៖ ' : ': ';
}
