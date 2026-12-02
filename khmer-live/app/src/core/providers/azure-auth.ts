import type * as SDK from 'microsoft-cognitiveservices-speech-sdk';

export type SpeechSdk = typeof SDK;

/**
 * How to authenticate with Azure AI Speech.
 *  - On a server (Node relay) the subscription key is used directly.
 *  - In the browser (PWA) the key NEVER leaves the PHP backend: the browser only receives a
 *    short-lived authorization token (valid 10 minutes) from `api/token.php` and passes it to the
 *    SDK with SpeechConfig.fromAuthorizationToken — Microsoft's documented pattern for web apps.
 */
export type AzureAuth =
  | { region: string; key: string }
  | { region: string; token: () => Promise<string> };

export async function speechConfig(sdk: SpeechSdk, auth: AzureAuth): Promise<SDK.SpeechConfig> {
  if ('key' in auth) return sdk.SpeechConfig.fromSubscription(auth.key, auth.region);
  return sdk.SpeechConfig.fromAuthorizationToken(await auth.token(), auth.region);
}

/** Tokens expire after 10 minutes; a long-lived recogniser/synthesizer must be given a fresh one. */
export const TOKEN_REFRESH_MS = 8 * 60_000;
