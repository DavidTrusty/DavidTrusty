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

describe('4.2 voice manager settings', () => {
  it('new users: Azure, then Gemini, then the phone; no Gemini preset chosen', () => {
    expect(DEFAULT_APP_SETTINGS).toMatchObject({ voiceOrder: ['azure', 'gemini', 'device'], geminiMale: '', geminiFemale: '' });
  });
  it('an existing user keeps every setting and gets the default order', async () => {
    mem.set('khmerlive.settings.v1', JSON.stringify({ onboarded: true, ui: 'en', voice: 'male', voiceBoost: 'strong', historyEnabled: true, liveEngine: 'gemini' }));
    const s = await loadSettings();
    expect(s).toMatchObject({ onboarded: true, ui: 'en', voice: 'male', voiceBoost: 'strong', historyEnabled: true, liveEngine: 'gemini', voiceOrder: ['azure', 'gemini', 'device'], geminiMale: '', geminiFemale: '' });
  });
  it('a saved order is cleaned (unknown ids out, missing ones in, the phone last unless first); bad presets dropped', async () => {
    mem.set('khmerlive.settings.v1', JSON.stringify({ voiceOrder: ['gemini', 'x', 'device', 'gemini'], geminiMale: 'Charon', geminiFemale: '<script>' }));
    let s = await loadSettings();
    expect(s.voiceOrder).toEqual(['gemini', 'azure', 'device']);
    expect(s.geminiMale).toBe('Charon');
    expect(s.geminiFemale).toBe('');
    mem.set('khmerlive.settings.v1', JSON.stringify({ voiceOrder: ['device', 'azure'] }));
    s = await loadSettings();
    expect(s.voiceOrder).toEqual(['device', 'azure', 'gemini']);
  });
});
