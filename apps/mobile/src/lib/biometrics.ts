/**
 * Biometric payment confirmation.
 *
 * At enrolment the device generates an Ed25519 key pair. The private key is kept in the Keychain /
 * Keystore; only the public key is sent to the server. To confirm a payment the app asks the OS for
 * Face ID / fingerprint, then signs a one-time server challenge. The server therefore verifies a
 * cryptographic proof from this device rather than trusting the app's word that "biometrics passed".
 */
import { ed25519 } from '@noble/curves/ed25519.js';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as Crypto from 'expo-crypto';
import * as LocalAuthentication from 'expo-local-authentication';
import { Platform } from 'react-native';
import { api } from './api';
import { KEYS, secureStorage } from './storage';

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
const unhex = (h: string) => new Uint8Array(h.match(/.{2}/g)!.map((x) => parseInt(x, 16)));

export interface BiometricSupport {
  available: boolean;
  enrolled: boolean;
  kind: 'face' | 'fingerprint' | 'iris' | 'none';
  /** Why biometrics are unavailable, when we know. */
  reason?: 'expo_go_ios';
}

export async function biometricSupport(): Promise<BiometricSupport> {
  if (Platform.OS === 'web') return { available: false, enrolled: false, kind: 'none' };
  // Face ID needs a usage description that Expo Go does not carry, so it only works in our own build.
  if (Platform.OS === 'ios' && Constants.executionEnvironment === ExecutionEnvironment.StoreClient) return { available: true, enrolled: false, kind: 'face', reason: 'expo_go_ios' };
  try {
    const [hardware, enrolled, types] = await Promise.all([LocalAuthentication.hasHardwareAsync(), LocalAuthentication.isEnrolledAsync(), LocalAuthentication.supportedAuthenticationTypesAsync()]);
    const kind = types.includes(LocalAuthentication.AuthenticationType.FACIAL_RECOGNITION) ? 'face' : types.includes(LocalAuthentication.AuthenticationType.FINGERPRINT) ? 'fingerprint' : types.includes(LocalAuthentication.AuthenticationType.IRIS) ? 'iris' : 'none';
    return { available: hardware, enrolled: hardware && enrolled, kind };
  } catch {
    return { available: false, enrolled: false, kind: 'none' };
  }
}

export const isBiometricEnabled = async () => !!(await secureStorage.get(KEYS.biometricKey));

async function prompt(reason: string): Promise<boolean> {
  const r = await LocalAuthentication.authenticateAsync({ promptMessage: reason, cancelLabel: 'Use passcode', disableDeviceFallback: true });
  return r.success;
}

/** Enable biometrics. Needs a step-up token obtained with the passcode. */
export async function enrolBiometrics(passcodeStepUpToken: string, reason: string): Promise<boolean> {
  if (!(await prompt(reason))) return false;
  const secret = Crypto.getRandomBytes(32);
  const publicKey = ed25519.getPublicKey(secret);
  await api('POST', '/v1/auth/biometric/enrol', { publicKey: hex(publicKey), stepUpToken: passcodeStepUpToken });
  await secureStorage.set(KEYS.biometricKey, hex(secret));
  return true;
}

export async function disableBiometrics(): Promise<void> {
  await secureStorage.remove(KEYS.biometricKey);
  try {
    await api('DELETE', '/v1/auth/biometric');
  } catch {
    // key is already gone locally; server copy is useless without it
  }
}

/** Unlock the app locally (no server round trip). */
export async function biometricUnlock(reason: string): Promise<boolean> {
  if (!(await isBiometricEnabled())) return false;
  return prompt(reason);
}

/** Returns a single-use step-up token, or null if the user cancelled / biometrics failed. */
export async function biometricStepUp(reason: string): Promise<string | null> {
  const secretHex = await secureStorage.get(KEYS.biometricKey);
  if (!secretHex) return null;
  if (!(await prompt(reason))) return null;
  const ch = await api<{ challengeId: string; nonce: string }>('POST', '/v1/auth/step-up/challenge');
  const signature = ed25519.sign(new TextEncoder().encode(`${ch.challengeId}.${ch.nonce}`), unhex(secretHex));
  const r = await api<{ stepUpToken: string }>('POST', '/v1/auth/step-up', { method: 'biometric', challengeId: ch.challengeId, signature: hex(signature) });
  return r.stepUpToken;
}

export async function passcodeStepUp(passcode: string): Promise<string> {
  const r = await api<{ stepUpToken: string }>('POST', '/v1/auth/step-up', { method: 'passcode', passcode });
  return r.stepUpToken;
}
