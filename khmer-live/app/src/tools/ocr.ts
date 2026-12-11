import type { Api } from '../engine/phpProviders';
import type { Register } from '../core/protocol';
import { relevantGlossary } from '../core/glossary';
import { native } from '../native/bridge';
import { batches, normalise, validBox, type OcrBlock, type SegmentCache } from './overlay';
import type { ToolCtx } from './client';

/**
 * 3.8: where the text of a camera frame or picture is read.
 * - 'mlkit': the Khmer Live Android app reads it ON THE PHONE (Google ML Kit, free, nothing sent): Latin,
 *   Chinese, Japanese, Korean, Devanagari scripts.
 * - 'textdetector': a browser that offers the Shape Detection API's TextDetector (rare; behind a flag in most
 *   Chrome versions) reads it locally. No language, Latin mostly.
 * - 'vision': the server's AI reads AND translates the picture (one request, any language incl. Khmer, Thai,
 *   Cyrillic, Arabic). Its boxes are approximate (a language model, not an OCR engine).
 */
export type OcrEngine = 'mlkit' | 'textdetector' | 'vision';
/** What the user may choose; 'ai' always asks the server. */
export type OcrScript = 'auto' | 'latin' | 'chinese' | 'japanese' | 'korean' | 'devanagari' | 'ai';
export const OCR_SCRIPTS: OcrScript[] = ['auto', 'latin', 'chinese', 'japanese', 'korean', 'devanagari', 'ai'];

export interface OcrRead { ok: boolean; engine: OcrEngine; script: string; ms: number; blocks: OcrBlock[]; error?: string }

interface TextDetectorLike { detect(src: CanvasImageSource): Promise<{ rawValue: string; boundingBox: DOMRectReadOnly }[]> }
const textDetectorCtor = (): (new () => TextDetectorLike) | null =>
  (typeof globalThis !== 'undefined' && (globalThis as { TextDetector?: new () => TextDetectorLike }).TextDetector) || null;

/** The free on-device reader available here, or null (then only the server can read pictures). */
export function onDeviceEngine(): 'mlkit' | 'textdetector' | null {
  if (native.canOcr()) return 'mlkit';
  if (textDetectorCtor()) return 'textdetector';
  return null;
}

/** Read the text of `canvas` on the device. Never sends anything. */
export async function readOnDevice(canvas: HTMLCanvasElement, script: OcrScript, jpeg: (c: HTMLCanvasElement) => string): Promise<OcrRead> {
  const t0 = Date.now();
  if (native.canOcr()) {
    const r = await native.ocr(jpeg(canvas), script === 'ai' ? 'auto' : script);
    if (!r) return { ok: false, engine: 'mlkit', script, ms: Date.now() - t0, blocks: [], error: 'timeout' };
    return {
      ok: r.ok, engine: 'mlkit', script: r.script, ms: r.ms, error: r.error || undefined,
      blocks: r.blocks.filter((b) => b.text && validBox(b.box)).map((b) => ({ text: b.text, lang: b.lang || 'und', box: b.box, lines: b.lines })),
    };
  }
  const Ctor = textDetectorCtor();
  if (Ctor) {
    try {
      const found = await new Ctor().detect(canvas);
      const W = canvas.width || 1, H = canvas.height || 1;
      const blocks = found.map((f) => {
        const r = f.boundingBox;
        const box: [number, number, number, number] = [r.x / W, r.y / H, (r.x + r.width) / W, (r.y + r.height) / H].map((v) => Math.min(1, Math.max(0, v))) as [number, number, number, number];
        return { text: f.rawValue, lang: 'und', box, lines: 1 };
      }).filter((b) => b.text && validBox(b.box));
      return { ok: true, engine: 'textdetector', script: 'latin', ms: Date.now() - t0, blocks };
    } catch { return { ok: false, engine: 'textdetector', script, ms: Date.now() - t0, blocks: [], error: 'failed' }; }
  }
  return { ok: false, engine: 'vision', script, ms: 0, blocks: [], error: 'no_device_ocr' };
}

export interface SegmentStats { requests: number; sentTexts: number }

/**
 * Translate the texts of `blocks` the cache does not know (text.php segments, one request per ≤ 60 texts),
 * store every answer, and return the blocks with `tr` filled. The dictionary goes along only for terms that
 * occur in the texts (3.7 rule). Throws the server's error (free allowance, not approved …) unchanged.
 */
export async function translateBlocks(api: Api, cache: SegmentCache, blocks: OcrBlock[],
  req: { tgtLang: string; register: Register; glossary: string } & ToolCtx, stats: SegmentStats, signal?: AbortSignal): Promise<{ blocks: OcrBlock[]; srcLang: string }> {
  const missing = cache.missing(req.tgtLang, req.register, blocks);
  let srcLang = 'und';
  for (const part of batches(missing)) {
    const r = await api.json<{ segments?: unknown; srcLang?: string }>('text.php', 'POST', {
      segments: part, srcLang: 'auto', tgtLang: req.tgtLang, register: req.register,
      glossary: relevantGlossary(req.glossary, part.join('\n')), spend: req.spend, confidential: req.confidential,
    }, signal);
    stats.requests++; stats.sentTexts += part.length;
    const out = Array.isArray(r.segments) ? r.segments : [];
    if (out.length !== part.length) throw Object.assign(new Error('segments'), { code: 'failed' });
    part.forEach((t, i) => { const tr = out[i]; if (typeof tr === 'string' && tr.trim()) cache.set(req.tgtLang, req.register, t, tr.trim()); });
    if (typeof r.srcLang === 'string' && r.srcLang !== 'und') srcLang = r.srcLang;
  }
  const filled = cache.fill(req.tgtLang, req.register, blocks);
  if (srcLang === 'und') srcLang = mainLang(blocks);
  return { blocks: filled, srcLang };
}

/** The language most blocks were read in ('und' when unknown). */
export function mainLang(blocks: OcrBlock[]): string {
  const n = new Map<string, number>();
  for (const b of blocks) if (b.lang && b.lang !== 'und') n.set(b.lang, (n.get(b.lang) ?? 0) + normalise(b.text).length);
  let best = 'und', max = 0;
  for (const [l, c] of n) if (c > max) { best = l; max = c; }
  return best;
}
