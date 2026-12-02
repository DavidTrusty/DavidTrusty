import type { Config } from '../config.ts';
import { MockStt, MockTranslator, MockTts } from '../../../app/src/core/providers/mock';
import * as sdk from 'microsoft-cognitiveservices-speech-sdk';
import { AzureStt } from '../../../app/src/core/providers/azure-stt';
import { SonioxStt } from './stt-soniox.ts';
import { AnthropicTranslator } from './translate-anthropic.ts';
import { OpenAiCompatTranslator } from './translate-openai-compat.ts';
import { AzureTts } from '../../../app/src/core/providers/azure-tts';
import type { Providers, SttProvider, Translator, TtsProvider } from '../../../app/src/core/providers/types';

export function buildProviders(cfg: Config): Providers {
  const stt: SttProvider =
    cfg.STT_PROVIDER === 'azure' ? new AzureStt(sdk, { key: cfg.AZURE_SPEECH_KEY, region: cfg.AZURE_SPEECH_REGION })
    : cfg.STT_PROVIDER === 'soniox' ? new SonioxStt(cfg.SONIOX_API_KEY, cfg.SONIOX_MODEL)
    : new MockStt();
  const translate: Translator =
    cfg.TRANSLATE_PROVIDER === 'anthropic' ? new AnthropicTranslator(cfg.ANTHROPIC_API_KEY, cfg.ANTHROPIC_MODEL)
    : cfg.TRANSLATE_PROVIDER === 'openai-compatible' ? new OpenAiCompatTranslator(cfg.OPENAI_COMPAT_BASE_URL, cfg.OPENAI_COMPAT_API_KEY, cfg.OPENAI_COMPAT_MODEL)
    : new MockTranslator();
  const tts: TtsProvider =
    cfg.TTS_PROVIDER === 'azure' ? new AzureTts(sdk, { key: cfg.AZURE_SPEECH_KEY, region: cfg.AZURE_SPEECH_REGION }, { female: cfg.AZURE_VOICE_FEMALE, male: cfg.AZURE_VOICE_MALE })
    : new MockTts();
  // If ANY stage is simulated the whole result is not a real translation, and the app must say so.
  const simulated = !!(stt.simulated || translate.simulated || tts.simulated);
  return { stt, translate, tts, simulated };
}
