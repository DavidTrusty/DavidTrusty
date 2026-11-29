import { getLocales } from 'expo-localization';
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import type { Language } from '@/lib/settings';
import { ApiError } from '@/lib/api';
import { en } from './en';
import { km } from './km';
import { zh } from './zh';

/**
 * Translation architecture: one typed dictionary per language. `en` is the source of truth and
 * every other language must satisfy the same TypeScript shape, so a missing key fails typecheck.
 * To add French/Japanese/Korean/Thai/Vietnamese: create `fr.ts` etc. typed as `Dictionary`, add it
 * to `resources` and `LANGUAGES`. Until a language is added, i18next falls back to English.
 */
export const LANGUAGES: { code: Language; name: string; nativeName: string }[] = [
  { code: 'en', name: 'English', nativeName: 'English' },
  { code: 'km', name: 'Khmer', nativeName: 'ភាសាខ្មែរ' },
  { code: 'zh', name: 'Chinese (Simplified)', nativeName: '简体中文' },
];
export const PLANNED_LANGUAGES = ['fr', 'ja', 'ko', 'th', 'vi'] as const;

void i18n.use(initReactI18next).init({
  resources: { en: { translation: en }, km: { translation: km }, zh: { translation: zh } },
  lng: 'en', // English is the initial default language
  fallbackLng: 'en',
  interpolation: { escapeValue: false },
  returnNull: false,
});

export function deviceLanguageSuggestion(): Language {
  const code = getLocales()[0]?.languageCode;
  return code === 'km' ? 'km' : code === 'zh' ? 'zh' : 'en';
}
export function setLanguage(lang: Language): void {
  if (i18n.language !== lang) void i18n.changeLanguage(lang);
}

/** Localised message for an API error, falling back to the server's (English) message. */
export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.isNetwork) return i18n.t('common.offline');
    for (const key of [`errors.${e.code}`, `scan.errors.${e.code}`]) if (i18n.exists(key)) return i18n.t(key);
    return e.message || i18n.t('common.genericError');
  }
  return i18n.t('common.genericError');
}
export default i18n;
