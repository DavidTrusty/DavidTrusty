import type { SpendMode } from '../core/protocol';
import type { Api } from '../engine/phpProviders';

/**
 * Client of api/assistant.php in "language" mode (3.1): the AI language assistant. The prompt is
 * built on the server; the phone sends the conversation, the task and the user's terminology
 * dictionary. Nothing from the saved documents is sent.
 */
export type LanguageTask = 'ask' | 'word' | 'sentence' | 'improve' | 'formal' | 'pronounce' | 'alternatives' | 'register';
export const LANGUAGE_TASKS: LanguageTask[] = ['word', 'sentence', 'improve', 'formal', 'pronounce', 'alternatives', 'register', 'ask'];

export interface LanguageParagraph { text: string; kind: 'general' | 'recommendation' }
export interface LanguageReply { paragraphs: LanguageParagraph[]; provider: string; simulated?: boolean }
export interface LanguageMessage { role: 'user' | 'assistant'; content: string }

export const MAX_TURNS = 12;
export const MAX_CHARS = 4000;

export function languageRequest(messages: LanguageMessage[], task: LanguageTask, o: { spend: SpendMode; glossary: string; lang: 'km' | 'en' }) {
  return {
    mode: 'language' as const,
    task,
    messages: messages.slice(-MAX_TURNS).map((m) => ({ role: m.role, content: m.content.slice(0, MAX_CHARS) })),
    snippets: [],
    spend: o.spend,
    confidential: false,
    glossary: o.glossary.slice(0, 2000),
    lang: o.lang,
  };
}

export async function askLanguage(api: Api, messages: LanguageMessage[], task: LanguageTask, o: { spend: SpendMode; glossary: string; lang: 'km' | 'en' }): Promise<LanguageReply> {
  const r = await api.json<{ paragraphs: { text: string; kind: string }[]; provider: string }>('assistant.php', 'POST', languageRequest(messages, task, o));
  return {
    provider: r.provider,
    paragraphs: (r.paragraphs ?? []).filter((p) => p.text).map((p) => ({ text: p.text, kind: p.kind === 'recommendation' ? 'recommendation' : 'general' })),
  };
}

/** The preview's stand-in answer: clearly marked, never presented as a real explanation. */
export function simulatedReply(question: string, task: LanguageTask): LanguageReply {
  return {
    simulated: true,
    provider: 'demo',
    paragraphs: [
      { kind: 'general', text: `[SIMULATED · ${task}] «${question.slice(0, 80)}»` },
      { kind: 'recommendation', text: '[SIMULATED] ឧទាហរណ៍នៃពាក្យដែលណែនាំ។' },
    ],
  };
}
