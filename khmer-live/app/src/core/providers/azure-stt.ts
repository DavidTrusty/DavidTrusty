import type * as SDK from 'microsoft-cognitiveservices-speech-sdk';
import { KHMER, SOURCE_LANGS, normLang } from '../languages';
import { TOKEN_REFRESH_MS, speechConfig, type AzureAuth, type SpeechSdk } from './azure-auth';
import type { SttCallbacks, SttProvider, SttStream } from './types';

/**
 * Azure AI Speech real-time recognition with *continuous* language identification, through the
 * official Speech SDK (no hand-written endpoints). The same code runs in Node and in the browser;
 * the SDK module is injected. Continuous identification accepts at most 10 candidate locales,
 * which is why SOURCE_LANGS has 10 entries; in conversation mode the candidates are just Khmer +
 * the partner's language, which is also more accurate.
 */
export class AzureStt implements SttProvider {
  readonly name = 'azure-speech';
  constructor(private sdk: SpeechSdk, private auth: AzureAuth) {}

  open(languages: string[], cb: SttCallbacks): SttStream {
    const sdk = this.sdk;
    const all = [KHMER, ...SOURCE_LANGS];
    // Language identification takes one locale per base language (zh-CN and zh-HK cannot be candidates
    // together) and at most ten candidates: the first of each base language wins, in priority order.
    const seen = new Set<string>();
    const locales = languages
      .map((c) => all.find((l) => l.code === c)?.azure)
      .filter((x): x is string => !!x)
      .filter((x) => { const base = x.split('-')[0]!; if (seen.has(base)) return false; seen.add(base); return true; })
      .slice(0, 10);
    if (!locales.length) throw new Error('no supported languages requested');

    let closed = false;
    let rec: SDK.SpeechRecognizer | null = null;
    let refresh: ReturnType<typeof setInterval> | undefined;
    const push = sdk.AudioInputStream.createPushStream(sdk.AudioStreamFormat.getWaveFormatPCM(16000, 16, 1));
    const fallback = normLang(locales[0]);
    const langOf = (r: SDK.SpeechRecognitionResult) => (r.language ? normLang(r.language) : fallback);

    void (async () => {
      const cfg = await speechConfig(sdk, this.auth);
      if (closed) return;
      // End a phrase after a short pause so finals arrive quickly; the segmenter handles speakers who never pause.
      cfg.setProperty(sdk.PropertyId.Speech_SegmentationSilenceTimeoutMs, '500');
      cfg.setProfanity(sdk.ProfanityOption.Raw); // an interpreter does not censor
      const audioConfig = sdk.AudioConfig.fromStreamInput(push);
      if (locales.length === 1) {
        cfg.speechRecognitionLanguage = locales[0]!;
        rec = new sdk.SpeechRecognizer(cfg, audioConfig);
      } else {
        const auto = sdk.AutoDetectSourceLanguageConfig.fromLanguages(locales);
        auto.mode = sdk.LanguageIdMode.Continuous;
        rec = sdk.SpeechRecognizer.FromConfig(cfg, auto, audioConfig);
      }
      rec.recognizing = (_s, e) => { if (!closed && e.result.text) cb.onPartial(e.result.text, langOf(e.result)); };
      rec.recognized = (_s, e) => {
        if (closed) return;
        if (e.result.reason === sdk.ResultReason.RecognizedSpeech && e.result.text) cb.onFinal(e.result.text, langOf(e.result));
      };
      rec.canceled = (_s, e) => {
        if (closed || e.reason !== sdk.CancellationReason.Error) return;
        const auth = e.errorCode === sdk.CancellationErrorCode.AuthenticationFailure || e.errorCode === sdk.CancellationErrorCode.Forbidden;
        // With tokens an auth failure usually just means "expired": a new stream gets a new token.
        cb.onError(new Error(`Azure STT: ${sdk.CancellationErrorCode[e.errorCode]} ${e.errorDetails ?? ''}`.trim()), auth && 'key' in this.auth);
      };
      rec.startContinuousRecognitionAsync(undefined, (err) => { if (!closed) cb.onError(new Error('Azure STT start: ' + err), false); });
      if ('token' in this.auth) {
        const auth = this.auth;
        refresh = setInterval(() => {
          void auth.token().then((t) => { if (rec && !closed) rec.authorizationToken = t; }).catch(() => undefined);
        }, TOKEN_REFRESH_MS);
      }
    })().catch((e: Error) => { if (!closed) cb.onError(new Error('Azure STT: ' + e.message), /unauthor|401|403/i.test(e.message)); });

    return {
      write: (pcm) => {
        if (closed) return;
        // the SDK wants an ArrayBuffer that it owns; it queues audio until the connection is up
        push.write(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + pcm.byteLength) as ArrayBuffer);
      },
      close: () => {
        if (closed) return;
        closed = true;
        clearInterval(refresh);
        try { push.close(); } catch { /* already closed */ }
        const r = rec;
        if (r) r.stopContinuousRecognitionAsync(() => r.close(), () => r.close());
      },
    };
  }
}
