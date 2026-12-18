import { isVoiceMatch, type VoiceMatch } from './core/speaker';
import { DEFAULT_VOICE_ORDER, normaliseOrder, type VoiceProviderId } from './core/voiceRouter';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { isBoost, type Boost } from './audio/loudness';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import type { UiLang } from './i18n';
import { DEFAULT_SETTINGS, isRegister, type SessionSettings } from './core/protocol';
import { GLOSSARY_KEEP_CHARS } from './core/glossary';
import { DEFAULT_APPEARANCE, migrateAppearance, type Appearance } from './theme';
import { deviceLabel } from './sync/device';

/** One entry of the personal terminology dictionary. */
export interface Term { src: string; km: string; category: string; note?: string }

/** Flatten the dictionary into the `source = translation` lines the server's prompt expects. */
export function termsToGlossary(terms: Term[]): string {
  return terms.filter((t) => t.src.trim() && t.km.trim()).map((t) => `${t.src.trim()} = ${t.km.trim()}`).join('\n').slice(0, GLOSSARY_KEEP_CHARS);
}
import type { Pace } from './engine/phpProviders';

export interface AppSettings extends SessionSettings {
  volume: number; // 0.2 – 1.5
  textSize: number; // subtitle size multiplier 0.8 – 2.0
  showSource: boolean;
  /** Appearance. 'prism' (Prism Liquid Glass Light) is the default since 4.1; Monochrome Glass, Hybrid, Glacier and Titanium are optional. */
  appearance: Appearance;
  /** set once the 3.2 move from the old Hybrid default to Monochrome Glass has happened */
  monoSeen: boolean;
  /** set once the 4.1 move from Monochrome Glass to Prism Liquid Glass has happened */
  prismSeen: boolean;
  /** visual effects: 'auto' = full, lighter on a weak device; 'lite' = the reduced-effects setting */
  effects: 'auto' | 'lite';
  /** solid surfaces instead of frosted glass (saves battery; also used automatically on request) */
  solidSurfaces: boolean;
  reduceMotion: boolean;
  /** large-text accessibility mode */
  largeText: boolean;
  haptics: boolean;
  /** lock the app with the phone's fingerprint/face/PIN */
  appLock: boolean;
  /** lock again after this many minutes in the background (0 = every time) */
  lockAfterMin: number;
  /** WebAuthn credential id (base64url) used for the local lock in a browser */
  lockCredential: string;
  /** conversation: talk only while holding a button (when automatic detection is unreliable) */
  pushToTalk: boolean;
  /** conversation: split screen, the top half faces the other person */
  faceToFace: boolean;
  /** recycle bin: delete for good after this many days (0 = never automatically) */
  binDays: number;
  /** the short welcome was shown (or skipped) */
  onboarded: boolean;
  /** pause when headphones are unplugged, so private translation never jumps to the loudspeaker */
  pauseOnUnplug: boolean;
  /** personal terminology as structured entries (also flattened into `glossary`) */
  terms: Term[];
  ui: UiLang;
  keepAwake: boolean;
  historyEnabled: boolean;
  serverUrl: string;
  /** Browser only: whether the user says headphones are worn ('auto' = whatever the device reports). */
  outputHint: 'auto' | 'bluetooth' | 'speaker';
  /** Recording length for free (recording-based) recognition: sooner voice vs more hours per day. */
  pace: Pace;
  /** how meetings are run: spoken translation, silent transcription, or silent + automatic minutes */
  meetingKind: 'live' | 'silent' | 'minutes';
  /** optional organisation line printed at the top of exported documents (never invented) */
  docHeader: string;
  /** 3.5, Live media only: 'standard' (recognise → translate → voice) or 'gemini' (Gemini Live, experimental) */
  liveEngine: 'standard' | 'gemini';
  /** 3.5.1: boost of the translated voice, every mode: normal | enhanced (+3 dB) | strong (+6 dB) | maximum (+9 dB) */
  voiceBoost: Boost;
  /**
   * 3.6, Live media: 'auto' (Smart Dubbing) | 'original' (voice style, Gemini Live) | 'male' | 'female' (fixed).
   * Starts as the saved fixed voice: Smart Dubbing becomes the default only after the owner's device tests.
   * 'male' / 'female' here and `voice` are kept the same (useApp.update).
   */
  voiceMatch: VoiceMatch;
  /** 4.2 Smart Voice Manager: which voice provider speaks first (Settings → Voice → Compare voices); device last unless put first */
  voiceOrder: VoiceProviderId[];
  /** 4.2: the Gemini preset the user chose for male / female sentences ('' = the server owner's setting). Google gives no gender. */
  geminiMale: string;
  geminiFemale: string;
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
  appearance: DEFAULT_APPEARANCE,
  monoSeen: true,
  prismSeen: true,
  effects: 'auto',
  solidSurfaces: false,
  reduceMotion: false,
  largeText: false,
  haptics: true,
  appLock: false,
  lockAfterMin: 5,
  lockCredential: '',
  pushToTalk: false,
  faceToFace: false,
  binDays: 30,
  terms: [],
  onboarded: false,
  pauseOnUnplug: true,
  ui: 'km',
  keepAwake: true,
  historyEnabled: false, // privacy first: nothing is kept unless the user asks
  serverUrl: defaultServer(),
  outputHint: 'auto',
  pace: 'balanced',
  meetingKind: 'silent',
  docHeader: '',
  voiceBoost: 'normal',
  voiceMatch: 'female',
  liveEngine: 'standard', // stays the default until real-device tests say otherwise
  voiceOrder: [...DEFAULT_VOICE_ORDER],
  geminiMale: '',
  geminiFemale: '',
  partnerLang: 'auto', // conversation: recognise the other person's language by itself
};

const K_SETTINGS = 'khmerlive.settings.v1';
const K_HISTORY = 'khmerlive.history.v1';
const K_TOKEN = 'khmerlive.token';
const HISTORY_MAX = 2000;

export async function loadSettings(): Promise<AppSettings> {
  try {
    const raw = await AsyncStorage.getItem(K_SETTINGS);
    const saved = raw ? (JSON.parse(raw) as Partial<AppSettings>) : {};
    // 2.x stored `theme: 'dark'|'light'`; 3.0 starts everyone on the approved Hybrid appearance
    delete (saved as { theme?: unknown }).theme;
    Object.assign(saved, migrateAppearance(saved)); // 3.2 Monochrome Glass, then 4.1 Prism Liquid Glass, each once
    if (saved.effects !== 'auto' && saved.effects !== 'lite') delete saved.effects;
    // 3.3.1: Simple/Full mode was removed (one unified home); drop the old choice, keep every other setting
    delete (saved as { uiMode?: unknown }).uiMode;
    if (!isRegister(saved.register)) delete saved.register; // 3.7: unknown style → Natural
    if (!isBoost(saved.voiceBoost)) delete saved.voiceBoost; // 3.5.1: unknown value → Normal
    // 3.6: no choice yet → the fixed voice the user already had (nothing changes by itself after the update)
    if (!isVoiceMatch(saved.voiceMatch)) saved.voiceMatch = saved.voice === 'male' ? 'male' : 'female';
    // the saved voice is the older setting: when the two disagree, it wins (never changed by an update)
    else if ((saved.voiceMatch === 'male' || saved.voiceMatch === 'female') && (saved.voice === 'male' || saved.voice === 'female')) saved.voiceMatch = saved.voice;
    // 4.2: the voice order is cleaned (unknown ids out, missing ones in, device last unless first); presets are names only
    saved.voiceOrder = normaliseOrder(saved.voiceOrder, true);
    for (const k of ['geminiMale', 'geminiFemale'] as const) if (typeof saved[k] !== 'string' || !/^([A-Za-z]{2,24})?$/.test(saved[k] as string)) delete saved[k];
    return { ...DEFAULT_APP_SETTINGS, ...saved, serverUrl: (FIXED_SERVER ? '' : saved.serverUrl) || DEFAULT_APP_SETTINGS.serverUrl };
  } catch { return DEFAULT_APP_SETTINGS; }
}

export async function saveSettings(s: AppSettings): Promise<void> {
  await AsyncStorage.setItem(K_SETTINGS, JSON.stringify(s)).catch(() => undefined);
}

/** 4.2: what the Android Live Media service needs of the voice manager settings (bridge 9, setMediaOptions) */
export function voiceManagerOptions(s: Pick<AppSettings, 'voiceOrder' | 'geminiMale' | 'geminiFemale'>): { voiceOrder: VoiceProviderId[]; geminiFemale: string; geminiMale: string } {
  return { voiceOrder: normaliseOrder(s.voiceOrder, true), geminiFemale: s.geminiFemale, geminiMale: s.geminiMale };
}

export function sessionSettings(s: AppSettings): SessionSettings {
  return { mode: s.mode, register: s.register, voice: s.voice, voiceMatch: s.voiceMatch, rate: s.rate, partnerLang: s.partnerLang, speak: s.speak, catchUp: s.catchUp, audioOut: s.audioOut, spend: s.spend, confidential: s.confidential, direction: s.direction, glossary: s.glossary };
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
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: code.trim(), device: deviceLabel() }),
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

export const clearToken = (): Promise<void> => setToken(null);
