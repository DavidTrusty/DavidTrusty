import type { SpendMode } from '../core/protocol';
import type { Library } from '../docs/library';
import type { Api } from '../engine/phpProviders';
import type { Briefing } from './types';

/** What the lead passes to the Assistant, Briefing and Calendar screens. */
export interface IntelProps {
  api: Api;
  spend: SpendMode;
  glossary: string;
  library: Library | null;
  speak: (text: string, lang: string) => Promise<void>;
  stopSpeaking: () => void;
  /** record a short spoken question and return its text; undefined = voice input unavailable */
  listen?: () => Promise<string>;
  openDoc: (docId: string, lineIndex?: number) => void;
  /** the lead wires the document exporters */
  onExport: (briefing: Briefing, format: 'docx' | 'pdf' | 'txt') => void;
  onBack: () => void;
}
