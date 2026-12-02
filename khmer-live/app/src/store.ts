import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import type { Line } from './engine/TranslatorClient';
import type { UiLang } from './i18n';
import { DEFAULT_SETTINGS, type SessionSettings } from './core/protocol';
import type { Pace } from './engine/phpProviders';

export interface AppSettings extends SessionSettings {
  volume: number; // 0.2 – 1.5
  textSize: number; // subtitle size multiplier 0.8 – 2.0
  showSource: boolean;
  theme: 'dark' | 'light';
  ui: UiLang;
  keepAwake: boolean;
  historyEnabled: boolean;
  serverUrl: string;
  /** Browser only: whether the user says headphones are worn ('auto' = whatever the device reports). */
  outputHint: 'auto' | 'bluetooth' | 'speaker';
  /** Recording length for free (recording-based) recognition: sooner voice vs more hours per day. */
  pace: Pace;
}

/** 'php' = the engine runs in the app with the PHP backend (the PWA). 'relay' = Node WebSocket relay. */
export const BACKEND: 'php' | 'relay' | 'preview' =
  process.env.EXPO_PUBLIC_BACKEND === 'relay' ? 'relay' : process.env.EXPO_PUBLIC_BACKEND === 'preview' ? 'preview' : 'php';
/** Interface preview: simulated engines, no server, nothing saved to a server. */
export const PREVIEW = BACKEND === 'preview';

function defaultServer(): string {
  const env = process.env.EXPO_PUBLIC_SERVER_URL;
  if (env) return env;
  if (Platform.OS === 'web' && typeof location !== 'undefined') {
    // PWA: the backend is the folder this page was served from, wherever it was uploaded
    if (BACKEND === 'php') return new URL('.', location.href).href.replace(/\/+$/, '');
    return `${location.protocol}//${location.hostname}:8787`;
  }
  return '';
}

/** The PWA always talks to the folder it was served from; there is no address to type. */
export const FIXED_SERVER = (BACKEND === 'php' && Platform.OS === 'web') || BACKEND === 'preview';

export const DEFAULT_APP_SETTINGS: AppSettings = {
  ...DEFAULT_SETTINGS,
  volume: 1,
  textSize: 1,
  showSource: false,
  theme: 'dark',
  ui: 'km',
  keepAwake: true,
  historyEnabled: false, // privacy first: nothing is kept unless the user asks
  serverUrl: defaultServer(),
  outputHint: 'auto',
  pace: 'balanced',
};

const K_SETTINGS = 'khmerlive.settings.v1';
const K_HISTORY = 'khmerlive.history.v1';
const K_TOKEN = 'khmerlive.token';
const HISTORY_MAX = 2000;

export async function loadSettings(): Promise<AppSettings> {
  try {
    const raw = await AsyncStorage.getItem(K_SETTINGS);
    const saved = raw ? (JSON.parse(raw) as Partial<AppSettings>) : {};
    return { ...DEFAULT_APP_SETTINGS, ...saved, serverUrl: (FIXED_SERVER ? '' : saved.serverUrl) || DEFAULT_APP_SETTINGS.serverUrl };
  } catch { return DEFAULT_APP_SETTINGS; }
}

export async function saveSettings(s: AppSettings): Promise<void> {
  await AsyncStorage.setItem(K_SETTINGS, JSON.stringify(s)).catch(() => undefined);
}

export function sessionSettings(s: AppSettings): SessionSettings {
  return { mode: s.mode, register: s.register, voice: s.voice, rate: s.rate, partnerLang: s.partnerLang, speak: s.speak, catchUp: s.catchUp, audioOut: s.audioOut, spend: s.spend, confidential: s.confidential };
}

// ---- device token (never a provider key: those live only on the server) --------------------------

export async function getToken(): Promise<string | null> {
  if (PREVIEW) return 'preview';
  try {
    if (Platform.OS === 'web') return globalThis.localStorage?.getItem(K_TOKEN) ?? null;
    return await SecureStore.getItemAsync(K_TOKEN);
  } catch { return null; }
}

export async function setToken(token: string | null): Promise<void> {
  try {
    if (Platform.OS === 'web') { if (token) globalThis.localStorage?.setItem(K_TOKEN, token); else globalThis.localStorage?.removeItem(K_TOKEN); }
    else if (token) await SecureStore.setItemAsync(K_TOKEN, token);
    else await SecureStore.deleteItemAsync(K_TOKEN);
  } catch { /* storage unavailable */ }
}

/** Exchange the access code for a device token. */
export async function login(serverUrl: string, code: string): Promise<boolean> {
  if (PREVIEW) return true;
  try {
    const r = await fetch(serverUrl.trim().replace(/\/+$/, '') + (BACKEND === 'php' ? '/api/auth.php' : '/v1/auth'), {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: code.trim() }),
    });
    if (!r.ok) return false;
    const j = (await r.json()) as { token?: string };
    if (!j.token) return false;
    await setToken(j.token);
    return true;
  } catch { return false; }
}

/** First launch of a build that was prepared with a server address and code: connect by itself. */
export async function autoLogin(serverUrl: string): Promise<void> {
  const code = process.env.EXPO_PUBLIC_ACCESS_CODE;
  if (!code || !serverUrl || (await getToken())) return;
  await login(serverUrl, code);
}

// ---- optional history ---------------------------------------------------------------------------

export interface HistoryItem { at: number; src: string; text: string; srcLang: string; tgtLang: string; }

export async function loadHistory(): Promise<HistoryItem[]> {
  try { return JSON.parse((await AsyncStorage.getItem(K_HISTORY)) ?? '[]') as HistoryItem[]; } catch { return []; }
}

let pending: Promise<void> = Promise.resolve();
export function appendHistory(l: Line): void {
  pending = pending.then(async () => {
    const all = await loadHistory();
    all.push({ at: l.at, src: l.src, text: l.text, srcLang: l.srcLang, tgtLang: l.tgtLang });
    await AsyncStorage.setItem(K_HISTORY, JSON.stringify(all.slice(-HISTORY_MAX))).catch(() => undefined);
  });
}

export async function clearHistory(): Promise<void> {
  await pending;
  await AsyncStorage.removeItem(K_HISTORY).catch(() => undefined);
}

export const clearToken = (): Promise<void> => setToken(null);
