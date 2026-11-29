import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

/**
 * Secrets (session tokens, device key) live in the iOS Keychain / Android Keystore via SecureStore.
 * The web build exists only for development previews and automated tests; there it falls back to
 * sessionStorage, which is NOT a secure store. The web build must never be shipped to customers.
 */
const web = Platform.OS === 'web';
const mem = new Map<string, string>();
const webStore = () => {
  try {
    return globalThis.sessionStorage ?? null;
  } catch {
    return null;
  }
};

export const secureStorage = {
  async get(key: string): Promise<string | null> {
    if (web) return webStore()?.getItem(key) ?? mem.get(key) ?? null;
    return SecureStore.getItemAsync(key);
  },
  async set(key: string, value: string): Promise<void> {
    if (web) {
      const s = webStore();
      if (s) s.setItem(key, value);
      else mem.set(key, value);
      return;
    }
    await SecureStore.setItemAsync(key, value, { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
  },
  async remove(key: string): Promise<void> {
    if (web) {
      webStore()?.removeItem(key);
      mem.delete(key);
      return;
    }
    await SecureStore.deleteItemAsync(key);
  },
};

export const KEYS = {
  session: 'khgopay.session',
  deviceId: 'khgopay.deviceId',
  biometricKey: 'khgopay.biometricKey',
  settings: 'khgopay.settings',
  onboarded: 'khgopay.onboarded',
} as const;
