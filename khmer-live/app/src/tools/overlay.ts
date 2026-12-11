/**
 * 3.8 camera translation: the platform-neutral part of "point the phone at text and see Khmer over it".
 * - `SegmentCache`: every piece of text translated once per session (key: language, style, normalised text);
 *   a sign seen again, a frame that barely changed or a re-opened photo costs no request.
 * - `LiveOcrPlan`: when the live camera may read (on the phone, free) and when it may ask the server to
 *   translate (only new text, only when the reading is stable, one request at a time, at most N per minute).
 * - geometry helpers to put an overlay on the right place of a picture shown with `object-fit: contain`.
 * Pure, unit-tested; the screen (`screens/CameraTranslate.tsx`) and the engines (`tools/ocr.ts`) use it.
 */

export type Box = [number, number, number, number]; // x0, y0, x1, y1 as fractions 0…1 of the picture

export interface OcrBlock {
  text: string;
  lang: string;
  box?: Box;
  lines?: number;
  /** translation of this block, when known */
  tr?: string;
}

/** Whitespace folded and trimmed; case kept (case can change meaning in German, acronyms …). */
export function normalise(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/** Letters and digits only: a block of punctuation or a single stray letter is not worth a request. */
export function worthTranslating(text: string): boolean {
  const n = (normalise(text).match(/[\p{L}\p{N}]/gu) ?? []).length;
  return n >= 2;
}

/** A frame's reading as one comparable key (order-independent: blocks move a little between frames). */
export function readingKey(blocks: OcrBlock[]): string {
  return blocks.map((b) => normalise(b.text)).filter(worthTranslating).sort().join('␞');
}

export class SegmentCache {
  private map = new Map<string, string>();
  hits = 0;
  constructor(private max = 400) {}
  private key(tgt: string, register: string, text: string) { return `${tgt}␟${register}␟${normalise(text)}`; }
  get(tgt: string, register: string, text: string): string | undefined {
    const k = this.key(tgt, register, text);
    const v = this.map.get(k);
    if (v !== undefined) { this.map.delete(k); this.map.set(k, v); }
    return v;
  }
  set(tgt: string, register: string, text: string, tr: string): void {
    const k = this.key(tgt, register, text);
    this.map.delete(k); this.map.set(k, tr);
    while (this.map.size > this.max) this.map.delete(this.map.keys().next().value as string);
  }
  get size() { return this.map.size; }
  /** The texts of `blocks` that still need a translation (unique, worth it, not cached), in reading order. */
  missing(tgt: string, register: string, blocks: OcrBlock[]): string[] {
    const out: string[] = [];
    for (const b of blocks) {
      const t = normalise(b.text);
      if (!worthTranslating(t) || out.includes(t)) continue;
      if (this.get(tgt, register, t) === undefined) out.push(t);
    }
    return out;
  }
  /** `blocks` with `tr` filled from the cache where known; counts reused answers. */
  fill(tgt: string, register: string, blocks: OcrBlock[], countHits = false): OcrBlock[] {
    return blocks.map((b) => {
      const tr = this.get(tgt, register, b.text);
      if (tr !== undefined && countHits) this.hits++;
      return tr !== undefined ? { ...b, tr } : b;
    });
  }
}

/** Split texts into requests the server accepts (text.php segments: ≤ 60 items, ≤ 5 000 characters). */
export function batches(texts: string[], maxItems = 60, maxChars = 4800): string[][] {
  const out: string[][] = [];
  let cur: string[] = [], chars = 0;
  for (const raw of texts) {
    const t = raw.slice(0, 1000);
    if (cur.length && (cur.length >= maxItems || chars + t.length > maxChars)) { out.push(cur); cur = []; chars = 0; }
    cur.push(t); chars += t.length;
  }
  if (cur.length) out.push(cur);
  return out;
}

export interface LiveOptions {
  /** read on the phone at most this often */
  readEveryMs: number;
  /** the same reading must be seen this many times in a row before it is translated */
  stableReads: number;
  /** translation requests per minute, at most */
  maxPerMinute: number;
}
export const LIVE_OCR_DEFAULTS: LiveOptions = { readEveryMs: 900, stableReads: 2, maxPerMinute: 8 };

export type LiveStep = 'translate' | 'cached' | 'unstable' | 'nothing' | 'busy' | 'capped';

/**
 * Decides, for every on-device reading of the live camera, whether to ask the server. Reading is free (on the
 * phone); a request is made only for text that is new, stable, and within the per-minute cap.
 */
export class LiveOcrPlan {
  private lastKey = '';
  private same = 0;
  private sent: number[] = [];
  inFlight = false;
  constructor(public opts: LiveOptions = LIVE_OCR_DEFAULTS) {}
  reset() { this.lastKey = ''; this.same = 0; this.inFlight = false; }
  sentInLastMinute(now: number) { this.sent = this.sent.filter((t) => now - t < 60_000); return this.sent.length; }
  /** `missing` = texts of this reading the cache does not know. */
  step(blocks: OcrBlock[], missing: string[], now: number): LiveStep {
    const key = readingKey(blocks);
    if (!key) { this.lastKey = ''; this.same = 0; return 'nothing'; }
    this.same = key === this.lastKey ? this.same + 1 : 1;
    this.lastKey = key;
    if (!missing.length) return 'cached';
    if (this.same < this.opts.stableReads) return 'unstable';
    if (this.inFlight) return 'busy';
    if (this.sentInLastMinute(now) >= this.opts.maxPerMinute) return 'capped';
    this.sent.push(now);
    return 'translate';
  }
}

/** Where a picture of size (iw, ih) is drawn inside a box (cw, ch) with object-fit: contain. */
export function containRect(cw: number, ch: number, iw: number, ih: number): { x: number; y: number; w: number; h: number } {
  if (!cw || !ch || !iw || !ih) return { x: 0, y: 0, w: cw, h: ch };
  const s = Math.min(cw / iw, ch / ih);
  const w = iw * s, h = ih * s;
  return { x: (cw - w) / 2, y: (ch - h) / 2, w, h };
}

/** Font size for an overlay: about the height of one line of the original text, readable, never huge. */
export function overlayFont(boxHeightPx: number, lines = 1): number {
  const perLine = boxHeightPx / Math.max(1, lines);
  return Math.round(Math.min(24, Math.max(11, perLine * 0.62)));
}

/** A box is usable for an overlay when it has an area inside the picture. */
export function validBox(b: unknown): b is Box {
  if (!Array.isArray(b) || b.length !== 4 || !b.every((v) => typeof v === 'number' && Number.isFinite(v))) return false;
  const [x0, y0, x1, y1] = b as number[];
  return x0! >= 0 && y0! >= 0 && x1! <= 1 && y1! <= 1 && x1! - x0! > 0.003 && y1! - y0! > 0.003;
}
