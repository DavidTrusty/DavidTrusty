import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * 3.7 text translation: the languages the server's text endpoint knows (KL_TOOLS_LANGS in
 * server-php/api/_tools_prompt.php; keep both lists equal), which ones the user picks most, and whether
 * text is translated while typing. Stored on the device only (no text, only language codes and counts).
 */
export const TEXT_LANGS = ['km', 'en', 'fr', 'zh', 'yue', 'vi', 'th', 'ja', 'ko', 'ru', 'de', 'es', 'lo', 'it', 'pt', 'id', 'ms', 'ar', 'hi', 'my', 'tl', 'nl', 'tr', 'pl', 'uk', 'bn'] as const;

/** Targets the server romanises (KL_TOOLS_ROMAN); Khmer is not among them on purpose. */
export const ROMAN_LANGS = ['zh', 'yue', 'ja', 'ko', 'ru', 'uk', 'th', 'ar', 'hi', 'bn'];

/** Alternatives are asked only for a short one-line phrase (KL_TEXT_ALT_MAX). */
export const ALT_MAX = 60;
export const wantsAlternatives = (text: string) => text.trim().length <= ALT_MAX && !text.trim().includes('\n');

export interface TextPrefs { recent: string[]; use: Record<string, number>; autoTranslate: boolean }
export const DEFAULT_PREFS: TextPrefs = { recent: [], use: {}, autoTranslate: true };
const KEY = 'kl.textPrefs.v1';

export async function loadTextPrefs(): Promise<TextPrefs> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    const j = JSON.parse(raw) as Partial<TextPrefs>;
    const known = (c: unknown): c is string => typeof c === 'string' && (TEXT_LANGS as readonly string[]).includes(c);
    return {
      recent: Array.isArray(j.recent) ? j.recent.filter(known).slice(0, 6) : [],
      use: Object.fromEntries(Object.entries(j.use ?? {}).filter(([k, v]) => known(k) && typeof v === 'number' && v > 0)),
      autoTranslate: j.autoTranslate !== false,
    };
  } catch { return { ...DEFAULT_PREFS }; }
}

export function saveTextPrefs(p: TextPrefs): void { void AsyncStorage.setItem(KEY, JSON.stringify(p)).catch(() => undefined); }

/** Record that `code` was chosen: most recent first (6), and a use count. 'auto' is not a language. */
export function noteLang(p: TextPrefs, code: string): TextPrefs {
  if (code === 'auto' || !(TEXT_LANGS as readonly string[]).includes(code)) return p;
  return { ...p, recent: [code, ...p.recent.filter((c) => c !== code)].slice(0, 6), use: { ...p.use, [code]: (p.use[code] ?? 0) + 1 } };
}

/** The pills shown without opening the list: Khmer, the current choice, recent, then most used, then defaults (max `n`). */
export function quickLangs(p: TextPrefs, current: string, n = 7): string[] {
  const byUse = Object.entries(p.use).sort((a, b) => b[1] - a[1]).map(([c]) => c);
  const out: string[] = [];
  for (const c of ['km', current, ...p.recent, ...byUse, 'en', 'fr', 'zh', 'vi', 'th']) {
    if (c === 'auto' || out.includes(c) || !(TEXT_LANGS as readonly string[]).includes(c)) continue;
    out.push(c);
    if (out.length === n) break;
  }
  return out;
}

/** Languages matching a search in either interface language or by code. */
export function searchLangs(q: string, label: (code: string, ui: 'km' | 'en') => string): string[] {
  const s = q.trim().toLowerCase();
  if (!s) return [...TEXT_LANGS];
  return TEXT_LANGS.filter((c) => c === s || label(c, 'en').toLowerCase().includes(s) || label(c, 'km').includes(q.trim()));
}

/**
 * A small in-memory cache of answers for this screen: typing back to a text already translated (or
 * swapping twice) costs no request. Never persisted.
 */
export class AnswerCache<T> {
  private map = new Map<string, T>();
  constructor(private max = 30) {}
  static key(parts: unknown[]): string { return JSON.stringify(parts); }
  get(k: string): T | undefined {
    const v = this.map.get(k);
    if (v !== undefined) { this.map.delete(k); this.map.set(k, v); }
    return v;
  }
  set(k: string, v: T): void {
    this.map.delete(k); this.map.set(k, v);
    while (this.map.size > this.max) this.map.delete(this.map.keys().next().value as string);
  }
  get size() { return this.map.size; }
}
