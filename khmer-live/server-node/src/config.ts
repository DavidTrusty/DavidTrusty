import 'dotenv/config';
import { z } from 'zod';

const bool = (d: boolean) =>
  z.string().optional().transform((v) => (v === undefined || v === '' ? d : ['1', 'true', 'yes', 'on'].includes(v.toLowerCase())));
const num = (d: number) =>
  z.string().optional().transform((v) => (v === undefined || v === '' ? d : Number(v))).refine((n) => Number.isFinite(n), 'must be a number');

const schema = z.object({
  PORT: num(8787),
  HOST: z.string().default('0.0.0.0'),
  /** development | production. In production the server refuses to start with mock providers or without secrets. */
  APP_ENV: z.enum(['development', 'production']).default('development'),

  // ---- access control -------------------------------------------------------------------------
  /** Comma separated `code:name` pairs, e.g. "743-218-906:Papa,551-020-377:David". */
  ACCESS_CODES: z.string().default(''),
  /** Secret used to sign device tokens (32+ random characters). */
  TOKEN_SECRET: z.string().default(''),
  TOKEN_DAYS: num(90),
  /** Token for GET /v1/usage. Empty = endpoint disabled. */
  ADMIN_TOKEN: z.string().default(''),
  /** Reject plain-HTTP requests (checks x-forwarded-proto). Turn on behind an HTTPS proxy. */
  REQUIRE_TLS: bool(false),

  // ---- providers ------------------------------------------------------------------------------
  STT_PROVIDER: z.enum(['mock', 'azure', 'soniox']).default('mock'),
  TRANSLATE_PROVIDER: z.enum(['mock', 'anthropic', 'openai-compatible']).default('mock'),
  TTS_PROVIDER: z.enum(['mock', 'azure']).default('mock'),

  AZURE_SPEECH_KEY: z.string().default(''),
  AZURE_SPEECH_REGION: z.string().default('southeastasia'),
  AZURE_VOICE_FEMALE: z.string().default('km-KH-SreymomNeural'),
  AZURE_VOICE_MALE: z.string().default('km-KH-PisethNeural'),

  SONIOX_API_KEY: z.string().default(''),
  SONIOX_MODEL: z.string().default(''),

  ANTHROPIC_API_KEY: z.string().default(''),
  ANTHROPIC_MODEL: z.string().default('claude-haiku-5-5'),

  /** Any OpenAI-compatible chat-completions endpoint (OpenAI, Gemini's compatibility endpoint, …). */
  OPENAI_COMPAT_BASE_URL: z.string().default(''),
  OPENAI_COMPAT_API_KEY: z.string().default(''),
  OPENAI_COMPAT_MODEL: z.string().default(''),

  // ---- behaviour ------------------------------------------------------------------------------
  /** Convert digits to Khmer number words in the text sent to the voice (subtitles keep digits). */
  TTS_SPELL_NUMBERS: bool(true),
  /** Optional path to a glossary file: one `source term = Khmer term` per line. */
  GLOSSARY_FILE: z.string().default(''),
  MAX_SESSIONS: num(4),
  MAX_SESSION_HOURS: num(8),

  // ---- spending -------------------------------------------------------------------------------
  DAILY_LIMIT_USD: num(10),
  MONTHLY_LIMIT_USD: num(100),
  /** List prices used for the running cost estimate. Check your providers' price pages and adjust. */
  PRICE_STT_PER_HOUR_USD: num(1.0),
  PRICE_TTS_PER_MILLION_CHARS_USD: num(15),
  PRICE_LLM_INPUT_PER_MTOK_USD: num(0.1),
  PRICE_LLM_OUTPUT_PER_MTOK_USD: num(0.5),
  DATA_DIR: z.string().default('./data'),
});

export type Config = z.infer<typeof schema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const cfg = schema.parse(env);
  const problems: string[] = [];
  const usesMock = [cfg.STT_PROVIDER, cfg.TRANSLATE_PROVIDER, cfg.TTS_PROVIDER].includes('mock');
  if (cfg.APP_ENV === 'production') {
    if (usesMock) problems.push('production cannot use mock providers');
    if (cfg.TOKEN_SECRET.length < 32) problems.push('TOKEN_SECRET must be at least 32 characters');
    if (!parseAccessCodes(cfg.ACCESS_CODES).size) problems.push('ACCESS_CODES is empty');
  }
  if ((cfg.STT_PROVIDER === 'azure' || cfg.TTS_PROVIDER === 'azure') && !cfg.AZURE_SPEECH_KEY) problems.push('AZURE_SPEECH_KEY is missing');
  if (cfg.STT_PROVIDER === 'soniox' && !cfg.SONIOX_API_KEY) problems.push('SONIOX_API_KEY is missing');
  if (cfg.TRANSLATE_PROVIDER === 'anthropic' && !cfg.ANTHROPIC_API_KEY) problems.push('ANTHROPIC_API_KEY is missing');
  if (cfg.TRANSLATE_PROVIDER === 'openai-compatible' && !(cfg.OPENAI_COMPAT_BASE_URL && cfg.OPENAI_COMPAT_API_KEY && cfg.OPENAI_COMPAT_MODEL))
    problems.push('OPENAI_COMPAT_BASE_URL, OPENAI_COMPAT_API_KEY and OPENAI_COMPAT_MODEL are required');
  if (problems.length) throw new Error('Configuration problem:\n - ' + problems.join('\n - '));
  return cfg;
}

export function parseAccessCodes(raw: string): Map<string, string> {
  const m = new Map<string, string>();
  for (const part of raw.split(',')) {
    const [code, name] = part.split(':').map((s) => s.trim());
    if (code && code.length >= 6) m.set(code, name || 'device');
  }
  return m;
}
