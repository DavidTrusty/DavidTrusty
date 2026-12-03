// v2.1 — unlock with the device's fingerprint / face / screen lock (optional, per device, off by default).
//
// How: the device's own authenticator (Touch ID, Face ID, Android fingerprint, Windows Hello) is asked, through the
// standard WebAuthn "PRF" extension, for a secret that only it can produce and only after the person is verified.
// That secret → HKDF-SHA-256 → an AES-GCM-256 key that encrypts the app password on this device. Unlocking asks the
// authenticator again, decrypts the password and signs in exactly as if it had been typed — so two-step sign-in,
// the server's attempt limits and offline unlocking all still apply. Nothing is sent to the server; no new
// algorithm is used. If the device cannot do this (no PRF support), the option says so and stays off.
//
// Honest limits: anyone who can pass this device's own fingerprint / face / screen-lock check can unlock the app on
// it. Changing the password switches it off on every device (each must turn it on again).

const K = 'mas.bio.v1';
const te = new TextEncoder(), td = new TextDecoder();
const b64 = (u8) => btoa(String.fromCharCode(...new Uint8Array(u8)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const rnd = (n) => crypto.getRandomValues(new Uint8Array(n));

export class BioError extends Error { constructor(code) { super(code); this.code = code; } }

function load() { try { return JSON.parse(localStorage.getItem(K) || 'null'); } catch (_) { return null; } }
function save(v) { try { if (v) localStorage.setItem(K, JSON.stringify(v)); else localStorage.removeItem(K); } catch (_) {} }

async function aesKey(prfOut, salt) {
  const base = await crypto.subtle.importKey('raw', prfOut, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt, info: te.encode('ChandyDocument bio unlock v1') }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

/** Ask the authenticator for the PRF secret of credential `id` with input `salt`. */
async function prf(id, salt) {
  let cred;
  try {
    cred = await navigator.credentials.get({ publicKey: {
      challenge: rnd(32),            // nothing is verified by a server: the protection is the PRF secret itself
      allowCredentials: [{ type: 'public-key', id }],
      userVerification: 'required',
      timeout: 60_000,
      extensions: { prf: { eval: { first: salt } } },
    } });
  } catch (e) { throw new BioError(e && e.name === 'NotAllowedError' ? 'cancelled' : 'failed'); }
  const out = cred && cred.getClientExtensionResults().prf?.results?.first;
  if (!out) throw new BioError('unsupported');
  return new Uint8Array(out);
}

export const Bio = {
  /** Can this device possibly do it? (a built-in authenticator that verifies the person). PRF is confirmed on setup. */
  async available() {
    try {
      if (!window.isSecureContext || !window.PublicKeyCredential || !navigator.credentials) return false;
      if (PublicKeyCredential.getClientCapabilities) {
        const c = await PublicKeyCredential.getClientCapabilities().catch(() => null);
        if (c && c['extension:prf'] === false) return false;
      }
      return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
    } catch (_) { return false; }
  },

  enabled() { return !!load(); },

  /** Turn on for this device: registers a credential, then encrypts `password` with its PRF secret. */
  async enable(password, label = 'ChandyDocument') {
    let cred;
    try {
      cred = await navigator.credentials.create({ publicKey: {
        rp: { name: 'ChandyDocument' },
        user: { id: rnd(16), name: label, displayName: label },
        challenge: rnd(32),
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
        authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' },
        timeout: 60_000,
        extensions: { prf: {} },
      } });
    } catch (e) { throw new BioError(e && e.name === 'NotAllowedError' ? 'cancelled' : 'failed'); }
    if (!cred || cred.getClientExtensionResults().prf?.enabled === false) throw new BioError('unsupported');
    const id = new Uint8Array(cred.rawId);
    const salt = rnd(32);
    const key = await aesKey(await prf(id, salt), salt);     // second prompt: some devices give the secret only on use
    const iv = rnd(12);
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: te.encode('bio') }, key, te.encode(password));
    save({ v: 1, id: b64(id), salt: b64(salt), iv: b64(iv), ct: b64(ct), at: Date.now() });
  },

  /** Ask for the fingerprint / face and return the password (to sign in with). */
  async unlock() {
    const s = load();
    if (!s) throw new BioError('off');
    const salt = unb64(s.salt);
    const key = await aesKey(await prf(unb64(s.id), salt), salt);
    try {
      return td.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(s.iv), additionalData: te.encode('bio') }, key, unb64(s.ct)));
    } catch (_) { throw new BioError('failed'); }
  },

  /** Forget it on this device (the credential itself stays in the device's list; it can be removed in its settings). */
  disable() { save(null); },
};
