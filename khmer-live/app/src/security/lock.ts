import { Platform } from 'react-native';
import { native } from '../native/bridge';

/**
 * App lock with the device's own fingerprint / face / PIN.
 *
 *  - Android app: BiometricPrompt through the native bridge (`native.authenticate`).
 *  - Browser / installed PWA: WebAuthn with a *platform* authenticator and user verification
 *    required. The credential never leaves the device and the app never sees the fingerprint or
 *    face; it only learns that the device's own check succeeded.
 *
 * Honest limits (docs/SECURITY.md): this is a local screen lock. In a browser there is no server
 * that verifies the WebAuthn signature, so it protects against someone picking up the unlocked
 * phone, not against an attacker with full control of the device. Documents stay encrypted with
 * the non-extractable device key either way.
 */
export type LockSupport = 'native' | 'webauthn' | 'none';

export async function lockSupport(): Promise<LockSupport> {
  if (native.available && native.canAuthenticate() === 'yes') return 'native';
  if (Platform.OS !== 'web') return 'none';
  try {
    const P = (globalThis as { PublicKeyCredential?: { isUserVerifyingPlatformAuthenticatorAvailable?: () => Promise<boolean> } }).PublicKeyCredential;
    if (P?.isUserVerifyingPlatformAuthenticatorAvailable && (await P.isUserVerifyingPlatformAuthenticatorAvailable())) return 'webauthn';
  } catch { /* not available */ }
  return 'none';
}

const b64u = (b: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const rnd = (n: number) => crypto.getRandomValues(new Uint8Array(n));

/** Turn the lock on: returns the credential id to store ('' for the native lock), or null on failure. */
export async function enrolLock(titleKm: string): Promise<string | null> {
  const s = await lockSupport();
  if (s === 'native') return (await native.authenticate(titleKm)) ? '' : null;
  if (s !== 'webauthn') return null;
  try {
    const cred = (await navigator.credentials.create({
      publicKey: {
        challenge: rnd(32),
        rp: { name: 'Khmer Live' },
        user: { id: rnd(16), name: 'khmer-live', displayName: 'Khmer Live' },
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
        authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' },
        timeout: 60_000,
        attestation: 'none',
      },
    })) as PublicKeyCredential | null;
    return cred ? b64u(cred.rawId) : null;
  } catch { return null; }
}

/** Ask the device to verify the owner. */
export async function unlock(credentialId: string, titleKm: string): Promise<boolean> {
  const s = await lockSupport();
  if (s === 'native') return native.authenticate(titleKm);
  if (s !== 'webauthn' || !credentialId) return false;
  try {
    const a = await navigator.credentials.get({
      publicKey: { challenge: rnd(32), allowCredentials: [{ type: 'public-key', id: unb64u(credentialId) }], userVerification: 'required', timeout: 60_000 },
    });
    return !!a;
  } catch { return false; }
}

/** Whether the app should lock now, given when it went to the background. */
export function shouldLock(enabled: boolean, hiddenAt: number | null, now: number, afterMin: number): boolean {
  if (!enabled || hiddenAt === null) return false;
  return now - hiddenAt >= afterMin * 60_000;
}
