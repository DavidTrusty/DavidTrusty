import { describe, expect, it, vi } from 'vitest';

const mem = new Map<string, string>();
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: async (k: string) => mem.get(k) ?? null, setItem: async (k: string, v: string) => { mem.set(k, v); } },
}));

vi.mock('react-native', () => ({ Platform: { OS: 'web' } }));
vi.mock('expo-secure-store', () => ({}));
vi.mock('./sync/device', () => ({ deviceLabel: () => 'test' }));

const { loadSettings, DEFAULT_APP_SETTINGS } = await import('./store');

describe('3.3.1 unified interface migration', () => {
  it('drops the old Simple/Full choice and keeps every other setting', async () => {
    mem.set('khmerlive.settings.v1', JSON.stringify({ uiMode: 'simple', onboarded: true, ui: 'en', voice: 'male', partnerLang: 'zh', pauseOnUnplug: false, appearance: 'monoDark' }));
    const s = await loadSettings();
    expect('uiMode' in s).toBe(false);
    expect(s).toMatchObject({ onboarded: true, ui: 'en', voice: 'male', partnerLang: 'zh', pauseOnUnplug: false });
  });
  it('new users get no mode setting at all', () => {
    expect('uiMode' in DEFAULT_APP_SETTINGS).toBe(false);
  });
});
