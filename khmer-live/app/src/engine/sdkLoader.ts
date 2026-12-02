import type { SpeechSdk } from '../core/providers/azure-auth';

let loading: Promise<SpeechSdk> | null = null;

/**
 * Loads Microsoft's Speech SDK browser bundle (shipped with the app in vendor/, not from a CDN) the
 * first time it is needed. It defines the global `SpeechSDK`.
 */
export function loadSpeechSdk(base: string): Promise<SpeechSdk> {
  const g = globalThis as unknown as { SpeechSDK?: SpeechSdk; document?: Document };
  if (g.SpeechSDK) return Promise.resolve(g.SpeechSDK);
  if (!g.document) return Promise.reject(new Error('The Speech SDK browser bundle needs a web view'));
  loading ??= new Promise<SpeechSdk>((resolve, reject) => {
    const s = g.document!.createElement('script');
    s.src = base.replace(/\/+$/, '') + '/vendor/speech-sdk.js';
    s.async = true;
    s.onload = () => (g.SpeechSDK ? resolve(g.SpeechSDK) : reject(new Error('Speech SDK did not load')));
    s.onerror = () => { loading = null; reject(new Error('Speech SDK could not be downloaded')); };
    g.document!.head.appendChild(s);
  });
  return loading;
}
