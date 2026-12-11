import { describe, expect, it, vi } from 'vitest';
vi.mock('@react-native-async-storage/async-storage', () => {
  const m = new Map<string, string>();
  return { default: { getItem: async (k: string) => m.get(k) ?? null, setItem: async (k: string, v: string) => { m.set(k, v); } } };
});
import AsyncStorage from '@react-native-async-storage/async-storage';
import { langLabel } from '../i18n';
import { AnswerCache, DEFAULT_PREFS, loadTextPrefs, noteLang, quickLangs, saveTextPrefs, searchLangs, TEXT_LANGS, wantsAlternatives } from './langPrefs';

describe('3.7 text translation preferences', () => {
  it('every language has a Khmer and an English name', () => {
    for (const c of TEXT_LANGS) { expect(langLabel(c, 'km')).not.toBe(c.toUpperCase()); expect(langLabel(c, 'en')).not.toBe(c.toUpperCase()); }
  });
  it('recent languages come first, auto and unknown codes are ignored', () => {
    let p = DEFAULT_PREFS;
    for (const c of ['ja', 'auto', 'xx', 'fr', 'ja']) p = noteLang(p, c);
    expect(p.recent).toEqual(['ja', 'fr']);
    expect(p.use).toEqual({ ja: 2, fr: 1 });
    expect(quickLangs(p, 'de').slice(0, 4)).toEqual(['km', 'de', 'ja', 'fr']);
    expect(quickLangs(p, 'km')).toHaveLength(7);
  });
  it('searches by English name, Khmer name or code', () => {
    const l = (c: string, u: 'km' | 'en') => langLabel(c, u);
    expect(searchLangs('jap', l)).toEqual(['ja']);
    expect(searchLangs('ជប៉ុន', l)).toEqual(['ja']);
    expect(searchLangs('tl', l)).toContain('tl');
    expect(searchLangs('zzz', l)).toEqual([]);
    expect(searchLangs('', l)).toHaveLength(TEXT_LANGS.length);
  });
  it('alternatives only for a short single-line phrase', () => {
    expect(wantsAlternatives('break a leg')).toBe(true);
    expect(wantsAlternatives('a\nb')).toBe(false);
    expect(wantsAlternatives('x'.repeat(61))).toBe(false);
  });
  it('the answer cache is bounded and keeps the most recently used', () => {
    const c = new AnswerCache<number>(2);
    c.set('a', 1); c.set('b', 2); c.get('a'); c.set('c', 3);
    expect(c.get('b')).toBeUndefined();
    expect(c.get('a')).toBe(1);
    expect(c.size).toBe(2);
  });
  it('preferences persist (codes and counts only) and broken data falls back to defaults', async () => {
    saveTextPrefs({ recent: ['fr', 'bogus'], use: { fr: 3, bogus: 9 }, autoTranslate: false });
    await new Promise((r) => setTimeout(r, 0));
    expect(await loadTextPrefs()).toEqual({ recent: ['fr'], use: { fr: 3 }, autoTranslate: false });
    await AsyncStorage.setItem('kl.textPrefs.v1', '{not json');
    expect(await loadTextPrefs()).toEqual(DEFAULT_PREFS);
  });
});
