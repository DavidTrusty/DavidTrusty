/**
 * Khmer line breaking.
 *
 * Khmer is written without spaces between words, so Word, LibreOffice and (to a lesser degree)
 * browsers do not know where a line may be broken: they either break in the middle of a word or
 * leave a long ragged gap. The standard remedy, the same one the Khmer Unicode keyboard uses, is a
 * ZERO WIDTH SPACE (U+200B) between words. `breakKhmer` adds them with the platform's own
 * dictionary segmenter (`Intl.Segmenter`, ICU); nothing is bundled.
 *
 * Guarantees:
 *  - only runs of Khmer characters are touched; Latin, digits, spaces, punctuation stay as they are;
 *  - a break is only ever placed BEFORE a Khmer base character (consonant, independent vowel,
 *    digit) and never after a coeng (U+17D2), so it can never fall inside a cluster: subscripts,
 *    dependent vowels and signs stay attached to their base;
 *  - never before Khmer punctuation (។ ៕ ៖ ៗ …), so a line cannot start with it;
 *  - idempotent: breaks already in the text are kept and not doubled;
 *  - without `Intl.Segmenter` the text is returned unchanged (the document then wraps the way the
 *    reading program decides).
 */

export const ZWSP = '\u200B';

/** Khmer block + Khmer symbols, with any ZWSP already between them. */
const KHMER_RUN = /[\u1780-\u17FF\u19E0-\u19FF\u200B]+/g;
const HAS_KHMER = /[\u1780-\u17FF\u19E0-\u19FF]/;

export function hasKhmer(text: string): boolean {
  return HAS_KHMER.test(text);
}

/** consonants and independent vowels U+1780–17B3, digits U+17E0–17E9 */
function isBase(code: number): boolean {
  return (code >= 0x1780 && code <= 0x17b3) || (code >= 0x17e0 && code <= 0x17e9);
}
/** letters, dependent vowels and signs (not punctuation or currency), digits */
function isWordChar(code: number): boolean {
  return (code >= 0x1780 && code <= 0x17d3) || code === 0x17dd || (code >= 0x17e0 && code <= 0x17e9);
}
function isDigit(code: number): boolean {
  return code >= 0x17e0 && code <= 0x17e9;
}

interface WordSegmenter { segment(input: string): Iterable<{ segment: string; index: number }> }
let cached: WordSegmenter | null | undefined;

function segmenter(): WordSegmenter | null {
  if (cached !== undefined) return cached;
  cached = null;
  try {
    const Seg = (Intl as unknown as { Segmenter?: new (l: string, o: { granularity: 'word' }) => WordSegmenter }).Segmenter;
    if (typeof Seg === 'function') cached = new Seg('km', { granularity: 'word' });
  } catch {
    cached = null;
  }
  return cached;
}

/** For tests: forget the cached segmenter (after changing `Intl.Segmenter`). */
export function resetSegmenterCache(): void {
  cached = undefined;
}

function breakRun(run: string, seg: WordSegmenter): string {
  // 1. take out the breaks that are already there, remembering where they were
  const kept = new Set<number>();
  let bare = '';
  for (const ch of run) {
    if (ch === ZWSP) kept.add(bare.length);
    else bare += ch;
  }
  if (!bare) return run;
  // 2. add the dictionary's word boundaries, where a break is safe
  const cuts = new Set<number>(kept);
  for (const s of seg.segment(bare)) {
    const i = s.index;
    if (i <= 0 || i >= bare.length) continue;
    const prev = bare.charCodeAt(i - 1);
    const next = bare.charCodeAt(i);
    if (!isBase(next)) continue; // never before a sign, a subscript or punctuation
    if (prev === 0x17d2) continue; // never after a coeng
    if (!isWordChar(prev)) continue; // after ។ ៖ … the text normally has its own space
    if (isDigit(prev) && isDigit(next)) continue; // keep numbers whole
    cuts.add(i);
  }
  // 3. write the run out again
  let out = '';
  for (let i = 0; i < bare.length; i++) {
    if (cuts.has(i)) out += ZWSP;
    out += bare[i];
  }
  if (cuts.has(bare.length)) out += ZWSP;
  return out;
}

/** Insert U+200B at Khmer word boundaries. See the notes at the top of this file. */
export function breakKhmer(text: string): string {
  if (!text || !HAS_KHMER.test(text)) return text;
  const seg = segmenter();
  if (!seg) return text;
  return text.replace(KHMER_RUN, (run) => (HAS_KHMER.test(run) ? breakRun(run, seg) : run));
}

/** Remove every U+200B (plain-text export, copying, file names). */
export function stripBreaks(text: string): string {
  return text.replace(/\u200B/g, '');
}
