/**
 * Text helpers for meeting memory: tokenisation of Khmer and Latin text, digit normalisation.
 *
 * Khmer is written without spaces between words. Words are found with the browser's own
 * dictionary-based segmenter (`Intl.Segmenter('km', { granularity: 'word' })`). Where it is not
 * available, Khmer runs are cut into overlapping character bigrams instead — coarser, but it still
 * matches the same words in the question and in the transcript. Latin text is split into words.
 */

const KHMER_DIGITS = '០១២៣៤៥៦៧៨៩';
/** Khmer digits → Latin digits (everything else unchanged). */
export function latinDigits(s: string): string {
  return s.replace(/[០-៩]/g, (d) => String(KHMER_DIGITS.indexOf(d)));
}

const KHMER = /[ក-៿᧠-᧿]/;
export const hasKhmer = (s: string) => KHMER.test(s);

/** Words that carry no meaning for search (question words, particles, articles). */
const STOP = new Set([
  // Khmer
  'តើ', 'អ្វី', 'ខ្លះ', 'អ្វីខ្លះ', 'នៃ', 'និង', 'ដែល', 'ជា', 'នៅ', 'ក្នុង', 'លើ', 'នេះ', 'នោះ', 'ទេ', 'បាន', 'ត្រូវ', 'នឹង', 'មាន', 'គឺ', 'ឬ', 'សូម', 'ទាំងអស់', 'ពី', 'ដល់', 'ទៅ', 'មក', 'ឲ្យ', 'អោយ', 'ឱ្យ', 'របស់', 'ហើយ', 'ការ', 'ៗ',
  // English
  'the', 'a', 'an', 'of', 'and', 'or', 'to', 'in', 'on', 'at', 'for', 'is', 'are', 'was', 'were', 'be', 'been', 'what', 'which', 'who', 'whom', 'when', 'did', 'do', 'does', 'this', 'that', 'these', 'those', 'it', 'its', 'with', 'by', 'from', 'about', 'please', 'all', 'any', 'me', 'my', 'we', 'our', 'there', 'has', 'have', 'had',
]);

/** Auxiliary words the segmenter often glues to the following verb («បានសម្រេច» → also «សម្រេច»). */
const KM_PREFIX = ['បាន', 'ត្រូវ', 'នឹង', 'មិន', 'កំពុង', 'ការ', 'សេចក្តី', 'ក្នុង'];

type Seg = { segment(s: string): Iterable<{ segment: string; isWordLike?: boolean }> };
let cached: Seg | null | undefined;
function defaultSegmenter(): Seg | null {
  if (cached !== undefined) return cached;
  const I = (globalThis as { Intl?: { Segmenter?: new (l: string, o: { granularity: 'word' }) => Seg } }).Intl;
  try { cached = I?.Segmenter ? new I.Segmenter('km', { granularity: 'word' }) : null; } catch { cached = null; }
  return cached;
}

export interface TokenizeOptions {
  /** null = force the bigram fallback (tests, old browsers) */
  segmenter?: Seg | null;
  /** keep stop words (default false) */
  keepStop?: boolean;
}

/** Character bigrams of a Khmer run ("ថវិកា" → "ថវ", "វិ", "ិក", …); a single character is kept as is. */
function bigrams(run: string): string[] {
  const c = [...run];
  if (c.length < 2) return c;
  const out: string[] = [];
  for (let i = 0; i < c.length - 1; i++) out.push(c[i]! + c[i + 1]!);
  return out;
}

/** Search tokens of a text: lower-case, Latin digits, no punctuation, no stop words. */
export function tokenize(text: string, opts: TokenizeOptions = {}): string[] {
  const src = latinDigits(text.normalize('NFC')).toLowerCase();
  const seg = opts.segmenter === undefined ? defaultSegmenter() : opts.segmenter;
  const out: string[] = [];
  const push = (w: string) => { if (w && (opts.keepStop || !STOP.has(w))) out.push(w); };
  if (seg) {
    for (const s of seg.segment(src)) {
      if (s.isWordLike === false) continue;
      const w = s.segment.trim();
      if (!w || !/[\p{L}\p{N}]/u.test(w)) continue;
      if (hasKhmer(w)) {
        push(w);
        for (const p of KM_PREFIX) if (w.length > p.length + 1 && w.startsWith(p)) push(w.slice(p.length));
      } else for (const part of w.split(/[^\p{L}\p{N}]+/u)) push(part);
    }
    return out;
  }
  // fallback: Latin words and Khmer bigrams
  for (const m of src.matchAll(/[ក-៿᧠-᧿]+|[\p{L}\p{N}]+/gu)) {
    const w = m[0];
    if (hasKhmer(w)) { if (!STOP.has(w)) for (const b of bigrams(w)) out.push(b); }
    else push(w);
  }
  return out;
}

/** True when every token of `needle` occurs in `hay` (both tokenised). */
export function containsTokens(hay: string, needle: string, opts?: TokenizeOptions): boolean {
  const n = tokenize(needle, opts);
  if (!n.length) return false;
  const h = new Set(tokenize(hay, opts));
  return n.every((t) => h.has(t));
}

/** Plain case-insensitive substring test after digit normalisation. */
export function includesLoose(hay: string, needle: string): boolean {
  const n = latinDigits(needle).trim().toLowerCase();
  return !!n && latinDigits(hay).toLowerCase().includes(n);
}
