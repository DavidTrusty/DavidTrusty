/**
 * Segmenter: turns a recogniser's stream of *partial* (still changing) and *final* results into
 * translation units, as early as is safe.
 *
 * Why: recognisers only finalise a phrase at a pause. A news presenter can speak for 20–30 s without
 * one, so waiting for finals would make the Khmer voice hopelessly late. Instead we cut a unit as
 * soon as the *beginning* of the current phrase has stopped changing ("stable prefix") and ends at a
 * sentence or clause boundary — the same thing a human simultaneous interpreter does.
 *
 * Guarantees (unit-tested):
 *  - every recognised word is emitted exactly once (no duplicates, no skips) as long as the
 *    recogniser's final result keeps the words of the stable prefix;
 *  - units come out in order;
 *  - nothing is emitted from text that is still changing.
 */

export interface SegmenterOptions {
  /** A prefix is "stable" when it was identical in this many consecutive partial results… */
  stablePartials: number;
  /** …or has not changed for this long (ms). */
  stableMs: number;
  /** Soft maximum unit length (tokens) before we cut at a clause boundary or, failing that, mid-clause. */
  maxTokens: number;
  /** Do not cut units shorter than this unless the phrase is final. */
  minTokens: number;
  /** Keep this many trailing tokens back when cutting mid-clause (the recogniser revises the tail most). */
  holdBack: number;
  /** Verb-final languages: only cut at sentence ends (or finals), never mid-clause, up to hardMaxTokens. */
  sentenceOnly: boolean;
  hardMaxTokens: number;
}

export const DEFAULT_SEGMENTER: SegmenterOptions = {
  stablePartials: 3,
  stableMs: 900,
  maxTokens: 16,
  minTokens: 4,
  holdBack: 2,
  sentenceOnly: false,
  hardMaxTokens: 45,
};

export interface Unit {
  text: string;
  /** true when this unit closes the recogniser's phrase (a real pause followed). */
  endOfPhrase: boolean;
}

const SENTENCE_END = /[.!?。！？…។៕]["'”’»)\]]*$/;
const CLAUSE_END = /[,;:，、；：—–]["'”’»)\]]*$/;
// Scripts written without spaces: each character is a token.
const UNSPACED = /[฀-๿ក-៿぀-ヿ㐀-䶿一-鿿豈-﫿]/;

export interface Token {
  text: string; // as written, including attached punctuation
  key: string; // comparison key: lower-cased, punctuation stripped
  spaceBefore: boolean;
}

export function tokenize(s: string): Token[] {
  const out: Token[] = [];
  let spaceBefore = false;
  for (const chunk of s.split(/(\s+)/)) {
    if (!chunk) continue;
    if (/^\s+$/.test(chunk)) { spaceBefore = true; continue; }
    // split unspaced-script runs into single characters, keep other runs whole
    let cur = '';
    const flush = () => {
      if (cur) { push(cur); cur = ''; }
    };
    const push = (text: string) => {
      const key = text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
      if (!key && out.length && !spaceBefore) {
        // pure punctuation: attach to the previous token
        out[out.length - 1]!.text += text;
      } else if (!key && out.length) {
        out[out.length - 1]!.text += ' ' + text;
      } else {
        out.push({ text, key, spaceBefore });
      }
      spaceBefore = false;
    };
    for (const ch of chunk) {
      if (UNSPACED.test(ch)) { flush(); push(ch); }
      else cur += ch;
    }
    flush();
  }
  return out;
}

export function join(tokens: Token[]): string {
  let s = '';
  tokens.forEach((t, i) => { s += (i > 0 && t.spaceBefore ? ' ' : '') + t.text; });
  return s.trim();
}

export class Segmenter {
  private opts: SegmenterOptions;
  /** tokens of the current phrase already emitted */
  private committed = 0;
  private history: Token[][] = [];
  /** since[i] = time at which token i last changed */
  private since: number[] = [];
  private lastPartial: Token[] = [];

  constructor(opts: Partial<SegmenterOptions> = {}) {
    this.opts = { ...DEFAULT_SEGMENTER, ...opts };
  }

  setOptions(opts: Partial<SegmenterOptions>): void {
    this.opts = { ...this.opts, ...opts };
  }

  /** Number of tokens recognised in the current phrase but not yet emitted. */
  get pendingTokens(): number {
    return Math.max(0, this.lastPartial.length - this.committed);
  }

  /** Feed a partial (unstable) hypothesis of the current phrase. `providerStableText` lets recognisers
   *  that mark the beginning of the text as final (token-level finality) say so directly. */
  partial(text: string, now: number, providerStableText?: string): Unit[] {
    const toks = tokenize(text);
    const same = commonPrefix(this.lastPartial, toks);
    this.since.length = toks.length;
    for (let i = same; i < toks.length; i++) this.since[i] = now;
    this.lastPartial = toks;
    this.history.push(toks);
    if (this.history.length > this.opts.stablePartials) this.history.shift();
    let stable = this.stableCount(now);
    if (providerStableText !== undefined) stable = Math.max(stable, commonPrefix(tokenize(providerStableText), toks));
    return this.cut(toks, stable, false);
  }

  /** Called on a timer so that a stable prefix is released even if no new partial arrives. */
  tick(now: number): Unit[] {
    if (!this.lastPartial.length) return [];
    return this.cut(this.lastPartial, this.stableCount(now), false);
  }

  private stableCount(now: number): number {
    const toks = this.lastPartial;
    // (a) identical in the last N partials
    let byCount = 0;
    if (this.history.length >= this.opts.stablePartials) {
      byCount = toks.length;
      for (const h of this.history) byCount = Math.min(byCount, commonPrefix(h, toks));
    }
    // (b) unchanged for stableMs
    let byTime = 0;
    while (byTime < toks.length && now - (this.since[byTime] ?? now) >= this.opts.stableMs) byTime++;
    return Math.max(byCount, byTime);
  }

  /** Feed the final text of the phrase: everything not yet emitted comes out now. */
  final(text: string): Unit[] {
    const toks = tokenize(text);
    const units = this.cut(toks, toks.length, true);
    this.reset();
    return units;
  }

  reset(): void {
    this.committed = 0;
    this.history = [];
    this.since = [];
    this.lastPartial = [];
  }

  private cut(toks: Token[], stable: number, isFinal: boolean): Unit[] {
    const o = this.opts;
    const units: Unit[] = [];
    for (;;) {
      const from = Math.min(this.committed, toks.length);
      const avail = stable - from;
      if (avail <= 0) break;
      if (isFinal && !this.sentenceBreak(toks, from, stable, 1)) {
        // no sentence boundary inside the rest: emit the rest as one unit (split only if huge)
        const end = avail > o.hardMaxTokens ? this.softBreak(toks, from, from + o.hardMaxTokens) : stable;
        units.push({ text: join(toks.slice(from, end)), endOfPhrase: end === toks.length });
        this.committed = end;
        continue;
      }
      // 1. sentence boundary inside the stable part
      const s = this.sentenceBreak(toks, from, stable, isFinal ? 1 : o.minTokens);
      if (s) {
        units.push({ text: join(toks.slice(from, s)), endOfPhrase: isFinal && s === toks.length });
        this.committed = s;
        continue;
      }
      if (isFinal) continue;
      // 2. too long: cut at a clause boundary, or mid-clause keeping the unstable tail back
      const limit = o.sentenceOnly ? o.hardMaxTokens : o.maxTokens;
      if (avail >= limit) {
        const end = this.softBreak(toks, from, stable - (o.sentenceOnly ? 0 : o.holdBack));
        if (end - from >= o.minTokens) {
          units.push({ text: join(toks.slice(from, end)), endOfPhrase: false });
          this.committed = end;
          continue;
        }
      }
      break;
    }
    return units.filter((u) => u.text.length > 0);
  }

  /** index just after the LAST sentence end in (from, to], if the unit would have >= min tokens */
  private sentenceBreak(toks: Token[], from: number, to: number, min: number): number | 0 {
    // earliest sentence end that satisfies min, so each sentence becomes its own unit quickly
    for (let i = from; i < to; i++) {
      if (SENTENCE_END.test(toks[i]!.text) && i + 1 - from >= min) {
        // "3.5", "M." style abbreviations: require the next token (if known) not to be a digit continuation
        if (/^\p{Lu}?\.$/u.test(toks[i]!.text) && i + 1 < toks.length) continue;
        return i + 1;
      }
    }
    return 0;
  }

  /** last clause boundary in (from, to], else `to` */
  private softBreak(toks: Token[], from: number, to: number): number {
    for (let i = Math.min(to, toks.length) - 1; i >= from + this.opts.minTokens - 1; i--) {
      if (CLAUSE_END.test(toks[i]!.text) || SENTENCE_END.test(toks[i]!.text)) return i + 1;
    }
    return Math.max(from, Math.min(to, toks.length));
  }
}

function commonPrefix(a: Token[], b: Token[]): number {
  const n = Math.min(a.length, b.length);
  let i = 0;
  while (i < n && a[i]!.key === b[i]!.key) i++;
  return i;
}
