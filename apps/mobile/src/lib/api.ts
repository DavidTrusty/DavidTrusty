import Constants from 'expo-constants';
import * as Crypto from 'expo-crypto';
import { Platform } from 'react-native';
import { normalizeServerUrl } from './serverUrl';
import { settings } from './settings';
import { KEYS, secureStorage } from './storage';
import { createStore } from './store';

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly details?: any) {
    super(message);
  }
  /** True when we cannot know whether the server received the request. */
  get isNetwork() {
    return this.status === 0;
  }
}

export interface SessionUser {
  id: string;
  email: string | null;
  phone: string | null;
  fullName: string;
  nationality: string;
  language: 'en' | 'km' | 'zh';
  homeCurrency: string;
  kycStatus: 'not_started' | 'in_progress' | 'pending_review' | 'approved' | 'rejected';
  isDemoAccount: boolean;
}
interface StoredSession {
  accessToken: string;
  refreshToken: string;
  sessionId: string;
}
interface SessionState {
  status: 'loading' | 'signedOut' | 'signedIn';
  user: SessionUser | null;
  locked: boolean;
}
export const session = createStore<SessionState>({ status: 'loading', user: null, locked: false });
export const useSession = session.use;
let tokens: StoredSession | null = null;

export function apiBaseUrl(): string {
  const override = settings.get().apiUrlOverride.trim();
  if (override) return normalizeServerUrl(override) ?? override.replace(/\/$/, '');
  const env = process.env.EXPO_PUBLIC_API_URL;
  if (env) return env.replace(/\/$/, '');
  if (Platform.OS === 'web' && typeof window !== 'undefined') return `${window.location.protocol}//${window.location.hostname}:4000`;
  // In development the phone reaches Metro at <computer-ip>:8081; the API runs on the same computer.
  const host = (Constants.expoConfig?.hostUri ?? (Constants as any).expoGoConfig?.debuggerHost ?? '').split(':')[0];
  return host ? `http://${host}:4000` : 'http://localhost:4000';
}

export async function getDeviceId(): Promise<string> {
  let id = await secureStorage.get(KEYS.deviceId);
  if (!id) {
    id = `dev-${Crypto.randomUUID()}`;
    await secureStorage.set(KEYS.deviceId, id);
  }
  return id;
}
export const newIdempotencyKey = () => `pay-${Crypto.randomUUID()}`;

async function raw(method: string, path: string, body?: unknown, headers: Record<string, string> = {}, timeoutMs = 20000): Promise<any> {
  if (settings.get().simulateOffline) throw new ApiError(0, 'NETWORK_OFFLINE', 'No internet connection (simulated).');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let res: Response;
  try {
    res = await fetch(`${apiBaseUrl()}${path}`, {
      method,
      headers: { accept: 'application/json', ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...headers },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
  } catch (e: any) {
    throw new ApiError(0, e?.name === 'AbortError' ? 'NETWORK_TIMEOUT' : 'NETWORK_ERROR', e?.name === 'AbortError' ? 'The request timed out.' : 'Cannot reach KH GoPay. Check your connection.');
  } finally {
    clearTimeout(timer);
  }
  let json: any = null;
  try {
    json = await res.json();
  } catch {
    // non-JSON body
  }
  if (!res.ok) throw new ApiError(res.status, json?.error?.code ?? 'HTTP_ERROR', json?.error?.message ?? `Request failed (${res.status}).`, json?.error?.details);
  return json;
}

let refreshing: Promise<boolean> | null = null;
async function refresh(): Promise<boolean> {
  if (!tokens) return false;
  refreshing ??= (async () => {
    try {
      const r = await raw('POST', '/v1/auth/refresh', { refreshToken: tokens!.refreshToken });
      tokens = { accessToken: r.accessToken, refreshToken: r.refreshToken, sessionId: r.sessionId };
      await secureStorage.set(KEYS.session, JSON.stringify(tokens));
      return true;
    } catch (e) {
      // Only a definite rejection signs the user out; a network failure keeps the session.
      if (e instanceof ApiError && !e.isNetwork) await clearSession();
      return false;
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

/** Authenticated request with one transparent token refresh. */
export async function api<T = any>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
  const auth = (): Record<string, string> => (tokens ? { authorization: `Bearer ${tokens.accessToken}` } : {});
  try {
    return await raw(method, path, body, { ...headers, ...auth() });
  } catch (e) {
    if (e instanceof ApiError && e.status === 401 && ['ACCESS_TOKEN_EXPIRED', 'SESSION_INVALID'].includes(e.code) && tokens) {
      if (await refresh()) return raw(method, path, body, { ...headers, ...auth() });
    }
    throw e;
  }
}

export async function adoptSession(r: { accessToken: string; refreshToken: string; sessionId: string; user: SessionUser }): Promise<void> {
  tokens = { accessToken: r.accessToken, refreshToken: r.refreshToken, sessionId: r.sessionId };
  await secureStorage.set(KEYS.session, JSON.stringify(tokens));
  session.set({ status: 'signedIn', user: r.user, locked: false });
}
export async function clearSession(): Promise<void> {
  tokens = null;
  await secureStorage.remove(KEYS.session);
  await secureStorage.remove(KEYS.biometricKey);
  session.set({ status: 'signedOut', user: null, locked: false });
}
export async function signOut(): Promise<void> {
  try {
    await api('POST', '/v1/auth/logout');
  } catch {
    // best effort
  }
  await clearSession();
}
export async function restoreSession(): Promise<void> {
  try {
    const stored = await secureStorage.get(KEYS.session);
    if (!stored) return session.set({ status: 'signedOut' });
    tokens = JSON.parse(stored);
    const me = await api<{ user: SessionUser }>('GET', '/v1/me');
    // A restored session always starts locked: the user must pass biometrics or passcode.
    session.set({ status: 'signedIn', user: me.user, locked: true });
  } catch (e) {
    if (e instanceof ApiError && e.isNetwork && tokens) return session.set({ status: 'signedIn', user: null, locked: true });
    await clearSession();
  }
}
export async function refreshUser(): Promise<void> {
  const me = await api<{ user: SessionUser }>('GET', '/v1/me');
  session.set({ user: me.user });
}
