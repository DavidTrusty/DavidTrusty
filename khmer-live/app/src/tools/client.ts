import { Api, ApiError } from '../engine/phpProviders';
import type { Register, SpendMode } from '../core/protocol';
import { relevantGlossary } from '../core/glossary';
import { classifyFailure } from '../core/netCause';
import { validBox } from './overlay';

/**
 * Calls from the translation tools to the PHP backend. Every request carries the spending mode and
 * the confidential flag; the server decides which provider may serve it (and refuses rather than
 * falling through to anything paid). No provider key is ever on the phone.
 */

export interface ToolCtx { spend: SpendMode; confidential: boolean }

/**
 * A view of the shared Api with this tool's own spending/confidential context, so engines that read
 * `api.ctx` (PhpTranslator) get the tool's settings without changing the running session's.
 */
export function scopedApi(api: Api, ctx: ToolCtx): Api {
  return {
    ctx: { ...ctx },
    url: (p: string) => api.url(p),
    headers: (e?: Record<string, string>) => api.headers(e),
    json: <T,>(path: string, method: 'GET' | 'POST', body?: unknown, signal?: AbortSignal) => api.json<T>(path, method, body, signal),
  } as unknown as Api;
}

/** 3.8: `box` = where the AI says the block is ([x0,y0,x1,y1] fractions, approximate); `tr` = its own translation. */
export interface VisionBlock { text: string; lang: string; box?: [number, number, number, number]; tr?: string }
export interface VisionResult { blocks: VisionBlock[]; translation: string; srcLang: string; uncertain: boolean; provider: string }

export async function visionTranslate(api: Api, req: { image: string; task?: 'read' | 'translate'; tgtLang?: string; register: Register; glossary: string } & ToolCtx, signal?: AbortSignal): Promise<VisionResult> {
  const r = await api.json<VisionResult>('vision.php', 'POST', {
    image: req.image, task: req.task ?? 'translate', tgtLang: req.tgtLang ?? 'km', register: req.register,
    glossary: req.glossary, spend: req.spend, confidential: req.confidential,
  }, signal);
  // defensive: keep only the fixed shape even if a future server sends more
  return {
    blocks: Array.isArray(r.blocks) ? r.blocks.filter((b) => b && typeof b.text === 'string').map((b) => ({
      text: b.text, lang: String(b.lang ?? 'und'),
      ...(validBox(b.box) ? { box: b.box } : {}), ...(typeof b.tr === 'string' && b.tr.trim() ? { tr: b.tr } : {}),
    })) : [],
    translation: typeof r.translation === 'string' ? r.translation : '',
    srcLang: typeof r.srcLang === 'string' ? r.srcLang : 'und',
    uncertain: !!r.uncertain,
    provider: String(r.provider ?? ''),
  };
}

export interface TextAlternative { text: string; meaning: string }
export interface TextResult { translation: string; srcLang: string; explanation?: string; alternatives?: TextAlternative[]; romanization?: string; provider: string }

export const TEXT_MAX = 5000;

/** One text.php request. `alternatives` / `romanize` only ask; the server decides (short phrase, supported target). */
export async function textTranslate(api: Api, req: { text: string; srcLang: string; tgtLang: string; register: Register; explain: boolean; glossary: string; alternatives?: boolean; romanize?: boolean } & ToolCtx, signal?: AbortSignal): Promise<TextResult> {
  const r = await api.json<TextResult>('text.php', 'POST', {
    text: req.text, srcLang: req.srcLang, tgtLang: req.tgtLang, register: req.register, explain: req.explain,
    alternatives: !!req.alternatives, romanize: !!req.romanize,
    glossary: relevantGlossary(req.glossary, req.text), spend: req.spend, confidential: req.confidential,
  }, signal);
  const out: TextResult = { translation: String(r.translation ?? ''), srcLang: String(r.srcLang ?? 'und'), provider: String(r.provider ?? '') };
  if (typeof r.explanation === 'string') out.explanation = r.explanation;
  if (Array.isArray(r.alternatives)) out.alternatives = r.alternatives.filter((a) => a && typeof a.text === 'string' && a.text.trim()).slice(0, 3).map((a) => ({ text: a.text, meaning: typeof a.meaning === 'string' ? a.meaning : '' }));
  if (typeof r.romanization === 'string' && r.romanization.trim()) out.romanization = r.romanization;
  return out;
}

function b64utf8(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

/** One ≤ 30 s WAV through api/transcribe.php (same headers as the live recogniser). */
export async function transcribeWav(api: Api, ctx: ToolCtx, wav: Uint8Array, prompt: string, lang: string, signal?: AbortSignal): Promise<{ text: string; language: string }> {
  const res = await fetch(api.url('transcribe.php'), {
    method: 'POST', cache: 'no-store', signal, body: wav as unknown as BodyInit,
    headers: await api.headers({
      'Content-Type': 'audio/wav', 'X-KL-Spend': ctx.spend, 'X-KL-Confidential': ctx.confidential ? '1' : '0',
      ...(lang && lang !== 'auto' ? { 'X-KL-Lang': lang } : {}), ...(prompt ? { 'X-KL-Prompt': b64utf8(prompt) } : {}),
    }),
  });
  if (!res.ok) throw new ApiError(res.status, await res.text().catch(() => ''));
  const j = (await res.json()) as { text?: string; language?: string };
  return { text: String(j.text ?? ''), language: String(j.language ?? '') };
}

/** AI summary of a transcript through api/summarize.php (stage "notes"); only summary and key points are used. */
export async function summarizeText(api: Api, ctx: ToolCtx, text: string, glossary: string, signal?: AbortSignal): Promise<{ summary: string; keyPoints: string[]; provider: string }> {
  const r = await api.json<{ minutes?: { summary?: unknown; keyPoints?: unknown }; provider?: string }>('summarize.php', 'POST', {
    stage: 'notes', text: text.slice(0, 24000), meta: {}, spend: ctx.spend, confidential: ctx.confidential, glossary,
  }, signal);
  const m = r.minutes ?? {};
  return {
    summary: typeof m.summary === 'string' ? m.summary : '',
    keyPoints: Array.isArray(m.keyPoints) ? m.keyPoints.filter((k): k is string => typeof k === 'string') : [],
    provider: String(r.provider ?? ''),
  };
}

/** Error → key of the message to show (see strings.ts `e_*`). */
export type ErrorKey = 'free_exhausted' | 'limit_reached' | 'not_approved' | 'no_vision_provider' | 'unauthorized' | 'image_too_large' | 'bad_image' | 'provider_unavailable' | 'network' | 'failed';

export function errorKey(e: unknown): ErrorKey {
  const code = (e as { code?: string })?.code ?? '';
  const known: ErrorKey[] = ['free_exhausted', 'limit_reached', 'not_approved', 'no_vision_provider', 'unauthorized', 'image_too_large', 'bad_image', 'provider_unavailable'];
  // 4.1.1: provider_unavailable WITH a retry time = the services are failing for a moment, not "not configured"
  if (code === 'provider_unavailable' && classifyFailure(e) === 'provider') return 'failed';
  if ((known as string[]).includes(code)) return code as ErrorKey;
  if (code === 'too_large') return 'image_too_large';
  if (e instanceof TypeError) return 'network'; // fetch could not connect
  return 'failed';
}
