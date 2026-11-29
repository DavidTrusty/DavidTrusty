import { createStore } from './store';
import { KEYS, secureStorage } from './storage';

export type Language = 'en' | 'km' | 'zh';
export interface Settings {
  language: Language;
  appearance: 'system' | 'light' | 'dark';
  /** Development only: simulate the phone being offline. */
  simulateOffline: boolean;
  apiUrlOverride: string;
  hydrated: boolean;
}
const store = createStore<Settings>({ language: 'en', appearance: 'system', simulateOffline: false, apiUrlOverride: '', hydrated: false });

export const settings = store;
export const useSettings = store.use;

export async function hydrateSettings(): Promise<void> {
  try {
    const raw = await secureStorage.get(KEYS.settings);
    if (raw) {
      const s = JSON.parse(raw) as Partial<Settings>;
      store.set({ language: s.language ?? 'en', appearance: s.appearance ?? 'system', apiUrlOverride: s.apiUrlOverride ?? '' });
    }
  } catch {
    // ignore corrupt settings
  }
  store.set({ hydrated: true });
}
export function updateSettings(patch: Partial<Settings>): void {
  store.set(patch);
  const { language, appearance, apiUrlOverride } = store.get();
  void secureStorage.set(KEYS.settings, JSON.stringify({ language, appearance, apiUrlOverride }));
}
