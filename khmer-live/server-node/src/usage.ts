import { mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import type { Config } from './config.ts';

import { zeroCounters as zero, type Counters, type Meter } from '../../app/src/core/session';

export function costUsd(c: Counters, cfg: Config): number {
  return (
    (c.sttSeconds / 3600) * cfg.PRICE_STT_PER_HOUR_USD +
    (c.ttsChars / 1e6) * cfg.PRICE_TTS_PER_MILLION_CHARS_USD +
    (c.llmIn / 1e6) * cfg.PRICE_LLM_INPUT_PER_MTOK_USD +
    (c.llmOut / 1e6) * cfg.PRICE_LLM_OUTPUT_PER_MTOK_USD
  );
}

/** Daily usage ledger persisted as a small JSON file: { "2026-12-02": Counters, … }. */
export class UsageLedger implements Meter {
  private days: Record<string, Counters> = {};
  private file: string;
  private dirty = false;
  private timer: NodeJS.Timeout | undefined;

  constructor(private cfg: Config, private simulated: boolean, private now: () => Date = () => new Date()) {
    this.file = join(cfg.DATA_DIR, 'usage.json');
    try { this.days = JSON.parse(readFileSync(this.file, 'utf8')); } catch { /* first run */ }
    this.timer = setInterval(() => this.flush(), 30_000);
    this.timer.unref();
  }

  private key(): string { return this.now().toISOString().slice(0, 10); }

  add(delta: Partial<Counters>): void {
    const d = (this.days[this.key()] ??= zero());
    d.sttSeconds += delta.sttSeconds ?? 0;
    d.ttsChars += delta.ttsChars ?? 0;
    d.llmIn += delta.llmIn ?? 0;
    d.llmOut += delta.llmOut ?? 0;
    this.dirty = true;
  }

  sessionUsd(c: Counters): number { return this.simulated ? 0 : costUsd(c, this.cfg); }
  dayLimitUsd(): number { return this.cfg.DAILY_LIMIT_USD; }

  /** Simulated (mock) providers cost nothing. */
  dayUsd(): number { return this.simulated ? 0 : costUsd(this.days[this.key()] ?? zero(), this.cfg); }

  monthUsd(): number {
    if (this.simulated) return 0;
    const m = this.key().slice(0, 7);
    return Object.entries(this.days).filter(([k]) => k.startsWith(m)).reduce((s, [, c]) => s + costUsd(c, this.cfg), 0);
  }

  /** null = fine; otherwise the reason new audio must not be processed. */
  limitReached(): string | null {
    if (this.cfg.DAILY_LIMIT_USD > 0 && this.dayUsd() >= this.cfg.DAILY_LIMIT_USD) return `daily limit of $${this.cfg.DAILY_LIMIT_USD} reached`;
    if (this.cfg.MONTHLY_LIMIT_USD > 0 && this.monthUsd() >= this.cfg.MONTHLY_LIMIT_USD) return `monthly limit of $${this.cfg.MONTHLY_LIMIT_USD} reached`;
    return null;
  }

  report() {
    return {
      simulated: this.simulated,
      todayUsd: round(this.dayUsd()), monthUsd: round(this.monthUsd()),
      dailyLimitUsd: this.cfg.DAILY_LIMIT_USD, monthlyLimitUsd: this.cfg.MONTHLY_LIMIT_USD,
      days: this.days,
    };
  }

  flush(): void {
    if (!this.dirty) return;
    try {
      mkdirSync(this.cfg.DATA_DIR, { recursive: true });
      writeFileSync(this.file + '.tmp', JSON.stringify(this.days, null, 1));
      renameSync(this.file + '.tmp', this.file);
      this.dirty = false;
    } catch (e) { console.error('[usage] could not save', (e as Error).message); }
  }
}

export const round = (n: number) => Math.round(n * 10000) / 10000;
