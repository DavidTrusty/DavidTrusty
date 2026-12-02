import Anthropic from '@anthropic-ai/sdk';
import { systemPrompt, userPrompt } from '../../../app/src/core/prompt';
import type { TranslateRequest, TranslateResult, Translator } from '../../../app/src/core/providers/types';

/**
 * Translation with Claude through the official SDK, streamed so the first Khmer words reach the
 * subtitle and the voice as early as possible.
 * Default model: Claude Haiku 5.5 — chosen for latency and cost; set ANTHROPIC_MODEL to
 * claude-sonnet-5-5 or claude-opus-5-5 to trade speed for quality (see tools/benchmark.ts).
 */
export class AnthropicTranslator implements Translator {
  readonly name: string;
  private client: Anthropic;

  constructor(apiKey: string, private model: string) {
    this.name = `anthropic:${model}`;
    this.client = new Anthropic({ apiKey, maxRetries: 1, timeout: 20_000 });
  }

  async translate(req: TranslateRequest, onDelta: (d: string) => void, signal: AbortSignal): Promise<TranslateResult> {
    // Thinking adds seconds before the first word; a live interpreter cannot afford it. Haiku 5.5
    // accepts `disabled`; models that reject it (Sonnet/Opus 5.5) run at the lowest effort instead.
    const canDisable = /haiku/.test(this.model);
    const stream = this.client.messages.stream(
      {
        model: this.model,
        max_tokens: 2000,
        system: [{ type: 'text', text: systemPrompt(req), cache_control: { type: 'ephemeral' } }],
        messages: [{ role: 'user', content: userPrompt(req) }],
        ...(canDisable ? { thinking: { type: 'disabled' as const } } : {}),
        output_config: { effort: 'low' },
      },
      { signal },
    );
    stream.on('text', onDelta);
    const msg = await stream.finalMessage();
    if (msg.stop_reason === 'refusal') throw new Error('translation model declined this segment');
    const text = msg.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
    const u = msg.usage;
    return {
      text,
      inTokens: u.input_tokens + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0),
      outTokens: u.output_tokens,
    };
  }
}
