import type { Library } from '../docs/library';
import type { SpendMode } from '../core/protocol';
import type { Api } from '../engine/phpProviders';
import { dmy, hm } from './dates';
import type { Hit } from './retrieve';
import type { Source } from './answers';
import type { IntelLang } from './strings';

/**
 * Client side of api/assistant.php. The prompt is built on the server; the phone sends the
 * conversation, and in "my meetings" mode the numbered search results (snippets) that the model may
 * use — nothing else from the library leaves the device.
 *
 * Confidentiality: when ANY snippet comes from a confidential document, or any earlier message of
 * the conversation was built from one, the request is marked confidential and the server uses only
 * approved providers (or refuses with `not_approved`, sending nothing).
 */

export interface Snippet { id: string; docTitle: string; date: string; text: string }
export type ParagraphKind = 'document' | 'general' | 'recommendation';
export interface Paragraph { text: string; kind: ParagraphKind; citations: string[] }
export interface AssistantReply {
  answer: string;
  paragraphs: Paragraph[];
  citations: string[];
  kind: ParagraphKind | 'mixed';
  notFound: boolean;
  provider: string;
}

export interface AssistantRequest {
  messages: { role: 'user' | 'assistant'; content: string }[];
  snippets: Snippet[];
  mode: 'general' | 'memory';
  spend: SpendMode;
  confidential: boolean;
  glossary: string;
  lang: IntelLang;
}

export const MAX_MESSAGES = 12;
export const MAX_MESSAGE_CHARS = 4000;
export const MAX_SNIPPETS = 30;
export const MAX_SNIPPET_CHARS = 1500;

export async function askAssistant(api: Api, req: AssistantRequest): Promise<AssistantReply> {
  const body = {
    ...req,
    messages: req.messages.slice(-MAX_MESSAGES).map((m) => ({ role: m.role, content: m.content.slice(0, MAX_MESSAGE_CHARS) })),
    snippets: req.snippets.slice(0, MAX_SNIPPETS).map((s) => ({ ...s, text: s.text.slice(0, MAX_SNIPPET_CHARS) })),
  };
  return api.json<AssistantReply>('assistant.php', 'POST', body);
}

/** Search hits → numbered snippets + the source behind each number (for the source chips). */
export function snippetsFromHits(hits: Hit[], max = MAX_SNIPPETS): { snippets: Snippet[]; sources: Record<string, Source>; confidential: boolean } {
  const snippets: Snippet[] = [];
  const sources: Record<string, Source> = {};
  let confidential = false;
  for (const h of hits.slice(0, max)) {
    const id = `S${snippets.length + 1}`;
    const when = h.field === 'line' ? `${dmy(h.at)} ${hm(h.at)}` : dmy(h.meetingAt);
    const lead = h.field === 'line' ? (h.speaker ? `${h.speaker}: ` : '') : `[${h.field}] `;
    const extra = h.field === 'action' ? `${h.owner ? ` (owner: ${h.owner})` : ''}${h.deadline ? ` (deadline: ${h.deadline})` : ''}` : '';
    const orig = h.original ? ` (original: ${h.original})` : '';
    snippets.push({ id, docTitle: h.docTitle, date: when, text: (lead + h.text + extra + orig).slice(0, MAX_SNIPPET_CHARS) });
    sources[id] = { docId: h.docId, docTitle: h.docTitle, meetingAt: h.meetingAt, field: h.field, confidential: h.confidential, ...(h.lineIndex !== undefined ? { lineIndex: h.lineIndex, at: h.at } : {}) };
    confidential ||= h.confidential;
  }
  return { snippets, sources, confidential };
}

// ---- conversation history (in memory by default; encrypted records only when the user opts in) ----

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  at: number;
  mode: 'general' | 'memory';
  /** built from a confidential document: never stored, and makes later requests confidential */
  confidential: boolean;
  /** answered directly from the minutes without AI */
  direct?: boolean;
  paragraphs?: Paragraph[];
  sources?: Source[];
  /** citation id → source (AI answers) */
  cite?: Record<string, Source>;
  provider?: string;
  notFound?: boolean;
  error?: string;
}

const HISTORY = 'assistant:history';
const KEEP = 'assistant:keep';
const MAX_KEPT = 200;

export async function getKeepHistory(lib: Library | null): Promise<boolean> { return !!lib && (await lib.getRecord<boolean>(KEEP)) === true; }

export async function setKeepHistory(lib: Library, on: boolean): Promise<void> {
  await lib.putRecord(KEEP, on);
  if (!on && (await lib.getRecord(HISTORY)) !== null) await lib.removeRecord(HISTORY);
}

export async function loadHistory(lib: Library | null): Promise<ChatMessage[]> {
  if (!lib || !(await getKeepHistory(lib))) return [];
  return (await lib.getRecord<ChatMessage[]>(HISTORY)) ?? [];
}

/** Stores the conversation when history is on. Confidential messages are never written. */
export async function saveHistory(lib: Library | null, msgs: ChatMessage[]): Promise<void> {
  if (!lib || !(await getKeepHistory(lib))) return;
  await lib.putRecord(HISTORY, msgs.filter((m) => !m.confidential && !m.error).slice(-MAX_KEPT));
}

export async function clearHistory(lib: Library | null): Promise<void> {
  if (lib && (await lib.getRecord(HISTORY)) !== null) await lib.removeRecord(HISTORY);
}

/** The messages to send for the next turn, and whether the conversation carries confidential content. */
export function conversationFor(msgs: ChatMessage[], question: string): { messages: AssistantRequest['messages']; confidential: boolean } {
  const prior = msgs.filter((m) => !m.error).slice(-(MAX_MESSAGES - 1));
  return {
    messages: [...prior.map((m) => ({ role: m.role, content: m.text })), { role: 'user' as const, content: question }],
    confidential: prior.some((m) => m.confidential),
  };
}

/** Text of an answer with its sources, for copy / share / save. */
export function answerWithSources(question: string, a: ChatMessage, labels: { question: string; answer: string; sources: string }, sourceLabel: (s: Source) => string): string {
  const srcs = a.sources ?? Object.values(a.cite ?? {});
  return [`${labels.question}: ${question}`, '', `${labels.answer}:`, a.text, ...(srcs.length ? ['', `${labels.sources}:`, ...srcs.map((s) => '• ' + sourceLabel(s))] : [])].join('\n');
}
