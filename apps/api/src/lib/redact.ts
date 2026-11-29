const SENSITIVE = /^(passcode|password|otp|code|token|refreshToken|accessToken|stepUpToken|registrationToken|authorization|signature|secret|apiKey|pan|cvv|cvc|pin|cardNumber|provider_token|providerToken|qrPayload)$/i;

/** Deep-redact sensitive keys and anything that looks like a card number before logging/auditing. */
export function redact<T>(value: T, depth = 0): T {
  if (depth > 6 || value === null || value === undefined) return value;
  if (typeof value === 'string') return value.replace(/\b\d(?:[ -]?\d){12,18}\b/g, '[REDACTED_PAN]') as T;
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1)) as T;
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = SENSITIVE.test(k) ? '[REDACTED]' : redact(v, depth + 1);
    return out as T;
  }
  return value;
}
export const maskEmail = (e: string) => e.replace(/^(.).*(@.*)$/, '$1***$2');
export const maskPhone = (p: string) => p.replace(/^(\+\d{1,3}).*(\d{2})$/, '$1••••••$2');
