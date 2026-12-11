/**
 * 3.9: session transcript helpers shared by the web transcript and the Android Live media transcript.
 * Pure functions (no React), so they have unit tests.
 */
import type { Line } from '../engine/TranslatorClient';
import type { NativeLine } from './bridge';

/** case-insensitive search in the translation and the original words; a blank query matches everything */
export function matchesQuery(l: Pick<Line, 'src' | 'text'>, q: string): boolean {
  const n = q.trim().toLocaleLowerCase();
  return !n || l.text.toLocaleLowerCase().includes(n) || l.src.toLocaleLowerCase().includes(n);
}

/** Android transcript lines in the shape of the web transcript (Khmer target; untranslated lines are not "done"). */
export function fromNative(lines: NativeLine[], marked: ReadonlySet<number>): Line[] {
  return lines.map((l) => ({ id: l.id, src: l.source, text: l.khmer ?? '', srcLang: l.lang, tgtLang: 'km', done: l.khmer != null, failed: l.failed, at: l.at, bookmarked: marked.has(l.id) }));
}
