/**
 * 3.7: the personal dictionary is sent only where it matters. A glossary is "source = translation" lines (the
 * structured terms flattened by `termsToGlossary`, the server's own list, a typed list). For each request only the
 * entries whose source OR translation appears in the text (or its context) are sent: hundreds of terms can be kept
 * without sending them all every few seconds, which would cost free tokens and slow every answer.
 * Platform-neutral (runs in the browser and in Node).
 */
export interface GlossaryEntry { src: string; tgt: string; line: string }

/** At most this many characters of terminology go with one request (the server keeps the same cap). */
export const GLOSSARY_SEND_CHARS = 2000;
/** What the phone keeps (about 500 terms). */
export const GLOSSARY_KEEP_CHARS = 40000;

export function parseGlossary(g: string): GlossaryEntry[] {
  const out: GlossaryEntry[] = [];
  for (const raw of g.split(/\r?\n/)) {
    const line = raw.trim();
    const i = line.indexOf('=');
    if (i <= 0) continue;
    const src = line.slice(0, i).trim(), tgt = line.slice(i + 1).trim();
    if (src && tgt) out.push({ src, tgt, line: `${src} = ${tgt}` });
  }
  return out;
}

const LATIN_WORD = /^[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{N}\s'’.-]+$/u;

/** Does `term` occur in `hay` (both lower-cased)? Words in alphabetic scripts must match whole words; others (Khmer, Chinese, Thai …) as written. */
export function occurs(term: string, hay: string): boolean {
  const t = term.toLowerCase();
  if (!t) return false;
  if (!LATIN_WORD.test(t)) return hay.includes(t);
  let from = 0;
  for (;;) {
    const i = hay.indexOf(t, from);
    if (i < 0) return false;
    const before = i === 0 ? '' : hay[i - 1]!, after = hay[i + t.length] ?? '';
    if (!/[\p{L}\p{N}]/u.test(before) && !/[\p{L}\p{N}]/u.test(after)) return true;
    from = i + 1;
  }
}

/** The entries of `glossary` used in `text` (source or translation side), newest-first order kept, within `maxChars`. */
export function relevantGlossary(glossary: string, text: string, maxChars = GLOSSARY_SEND_CHARS): string {
  const hay = text.toLowerCase();
  if (!hay.trim()) return '';
  const seen = new Set<string>();
  const lines: string[] = [];
  let used = 0;
  for (const e of parseGlossary(glossary)) {
    const key = e.src.toLowerCase();
    if (seen.has(key)) continue;
    if (!occurs(e.src, hay) && !occurs(e.tgt, hay)) continue;
    if (used + e.line.length + 1 > maxChars) break;
    seen.add(key); lines.push(e.line); used += e.line.length + 1;
  }
  return lines.join('\n');
}
