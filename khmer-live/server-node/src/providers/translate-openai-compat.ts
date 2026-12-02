import { systemPrompt, userPrompt } from '../../../app/src/core/prompt';
import type { TranslateRequest, TranslateResult, Translator } from '../../../app/src/core/providers/types';

/**
 * Translation through any endpoint that implements the OpenAI chat-completions streaming format
 * (`POST {base}/chat/completions`, `stream: true`, SSE `data:` lines). The base URL, key and model
 * all come from configuration — nothing provider-specific is hard-coded here.
 */
export class OpenAiCompatTranslator implements Translator {
  readonly name: string;
  constructor(private baseUrl: string, private apiKey: string, private model: string) {
    this.name = `openai-compatible:${model}`;
    this.baseUrl = baseUrl.replace(/\/+$/, '');
  }

  async translate(req: TranslateRequest, onDelta: (d: string) => void, signal: AbortSignal): Promise<TranslateResult> {
    const res = await fetch(this.baseUrl + '/chat/completions', {
      method: 'POST',
      signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]),
      headers: { 'content-type': 'application/json', authorization: `Bearer ${this.apiKey}` },
      body: JSON.stringify({
        model: this.model,
        stream: true,
        stream_options: { include_usage: true },
        messages: [
          { role: 'system', content: systemPrompt(req) },
          { role: 'user', content: userPrompt(req) },
        ],
      }),
    });
    if (!res.ok || !res.body) throw new Error(`translate HTTP ${res.status}: ${(await res.text().catch(() => '')).slice(0, 200)}`);
    let text = '', inTokens = 0, outTokens = 0, buf = '';
    const dec = new TextDecoder();
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      buf += dec.decode(chunk, { stream: true });
      let nl: number;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (data === '[DONE]') continue;
        try {
          const j = JSON.parse(data);
          const d: unknown = j.choices?.[0]?.delta?.content;
          if (typeof d === 'string' && d) { text += d; onDelta(d); }
          if (j.usage) { inTokens = j.usage.prompt_tokens ?? inTokens; outTokens = j.usage.completion_tokens ?? outTokens; }
        } catch { /* ignore keep-alive / partial lines */ }
      }
    }
    // some endpoints omit usage on streams: estimate so the spending limit still works
    if (!inTokens) inTokens = Math.ceil((systemPrompt(req).length + userPrompt(req).length) / 3);
    if (!outTokens) outTokens = Math.ceil(text.length / 2);
    return { text, inTokens, outTokens };
  }
}
