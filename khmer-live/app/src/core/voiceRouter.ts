/**
 * 4.2 Smart Voice Manager: which voice provider speaks the next sentence (docs/VOICE_MANAGER_4.2.md §2).
 * Kept identical to Android's core/VoiceRouter.kt; both must pass every case of docs/voice-router-vectors.json.
 *
 * - Each sentence is spoken by the first provider that is `ready`, in the user's order intersected with what the
 *   server allows for this session.
 * - A failed sentence tries the next provider once (at most one attempt per provider per sentence).
 * - No background polling: a provider that rests, waits for a limit or has used up its allowance is tried again only
 *   when a later sentence finds that its time has passed ("automatic recovery" without extra requests).
 * - `off` (not set up, refused, not approved) lasts until the end of the session.
 *
 * Platform-neutral (core): no DOM, no timers; the caller passes the time.
 */
import type { NetCause } from './netCause';

export const VOICE_PROVIDERS = ['azure', 'gemini', 'local', 'device'] as const;
export type VoiceProviderId = (typeof VOICE_PROVIDERS)[number];
export const isVoiceProvider = (v: unknown): v is VoiceProviderId => typeof v === 'string' && (VOICE_PROVIDERS as readonly string[]).includes(v);

/** The order a new user gets; `local` is reserved (no on-device Khmer voice is shipped in 4.2). */
export const DEFAULT_VOICE_ORDER: readonly VoiceProviderId[] = ['azure', 'gemini', 'device'];

export type VoiceStateKind = 'ready' | 'resting' | 'limited' | 'exhausted' | 'off';
export interface VoiceState { kind: VoiceStateKind; /** ms since 1970 when it is tried again (resting / limited / exhausted) */ until: number; /** what put it there */ cause: NetCause | null }

/** What a provider answered for one sentence: 'ok', or the classified failure with an optional absolute time (Retry-After / resetAt). */
export type VoiceOutcome = 'ok' | { cause: NetCause; untilMs?: number };

export const VOICE_ROUTER_DEFAULTS = { restMs: 60_000, minLimitMs: 2_000, maxWaitMs: 900_000 };
export type VoiceRouterTimes = typeof VOICE_ROUTER_DEFAULTS;

/** Why the voice changed, as the user is told: allowance used up, a limit, an outage, not set up, or the better voice is back. */
export type SwitchWhy = 'quota' | 'limit' | 'outage' | 'setup' | 'back';
export function switchWhy(cause: NetCause | null): SwitchWhy {
  if (cause === 'quota') return 'quota';
  if (cause === 'rate_limit') return 'limit';
  if (cause === 'auth' || cause === 'not_approved' || cause === 'config') return 'setup';
  return 'outage';
}

/**
 * The user's order, cleaned: known providers once each and `device` moved to the end unless the user put it first
 * on purpose. `fill` (the stored setting) adds the providers that are missing, in the default order; an empty or
 * unreadable order is the default.
 */
export function normaliseOrder(order: unknown, fill = false): VoiceProviderId[] {
  const raw = Array.isArray(order) ? order.filter(isVoiceProvider) : [];
  const out: VoiceProviderId[] = [];
  for (const id of [...raw, ...(fill || !raw.length ? DEFAULT_VOICE_ORDER : [])]) if (!out.includes(id)) out.push(id);
  const i = out.indexOf('device');
  if (i > 0) { out.splice(i, 1); out.push('device'); }
  return out;
}

export class VoiceRouter {
  private states = new Map<VoiceProviderId, VoiceState>();
  private order: VoiceProviderId[];
  private allowed: VoiceProviderId[] | null;
  /** the provider that spoke the last spoken sentence */
  lastSpoke: VoiceProviderId | null = null;
  /** sentences where the speaking provider changed (counted for usage.php) */
  switches = 0;

  constructor(order: readonly string[], allowed?: readonly string[] | null, private times: VoiceRouterTimes = VOICE_ROUTER_DEFAULTS) {
    this.order = normaliseOrder(order);
    this.allowed = allowed ? allowed.filter(isVoiceProvider) : null;
  }

  setOrder(order: readonly string[]): void { this.order = normaliseOrder(order); }

  /** The providers this session may use, in the user's order. */
  providers(): VoiceProviderId[] { return this.order.filter((id) => !this.allowed || this.allowed.includes(id)); }

  /** The state at `now` (a time that has passed reads `ready`). */
  state(id: VoiceProviderId, now: number): VoiceState {
    const s = this.states.get(id);
    if (!s || s.kind === 'ready') return { kind: 'ready', until: 0, cause: null };
    if (s.kind !== 'off' && now >= s.until) return { kind: 'ready', until: 0, cause: null };
    return s;
  }

  /** The providers to try for the next sentence, in order: the ready ones. */
  candidates(now: number): VoiceProviderId[] { return this.providers().filter((id) => this.state(id, now).kind === 'ready'); }

  /** Record what a provider answered. */
  report(id: VoiceProviderId, outcome: VoiceOutcome, now: number): void {
    if (outcome === 'ok') { this.states.set(id, { kind: 'ready', until: 0, cause: null }); return; }
    const { cause } = outcome;
    const asked = typeof outcome.untilMs === 'number' && outcome.untilMs > 0 ? outcome.untilMs : null;
    const T = this.times;
    switch (cause) {
      case 'quota':
        // the server's reset time (next day / next month); unknown → look again after the longest brief wait
        this.states.set(id, { kind: 'exhausted', until: asked ?? now + T.maxWaitMs, cause });
        return;
      case 'rate_limit':
        this.states.set(id, { kind: 'limited', until: Math.min(now + T.maxWaitMs, Math.max(now + T.minLimitMs, asked ?? 0)), cause });
        return;
      case 'auth': case 'not_approved': case 'config':
        this.states.set(id, { kind: 'off', until: 0, cause });
        return;
      default: // offline, unreachable, server, provider: rest a minute, or longer when the server asked (≤ 15 min)
        this.states.set(id, { kind: 'resting', until: Math.min(now + T.maxWaitMs, Math.max(now + T.restMs, asked ?? 0)), cause });
    }
  }

  /** A sentence is finished: who spoke (null = nobody could). Returns whether the voice changed. */
  finish(spoke: VoiceProviderId | null): { switched: boolean; from: VoiceProviderId | null } {
    if (!spoke) return { switched: false, from: this.lastSpoke };
    const from = this.lastSpoke;
    const switched = from !== null && from !== spoke;
    if (switched) this.switches++;
    this.lastSpoke = spoke;
    return { switched, from };
  }

  /**
   * Why the voice moved from `from` to `to`: `back` when `to` comes earlier in the order (the better voice
   * recovered), otherwise the reason `from` is not ready.
   */
  why(from: VoiceProviderId, to: VoiceProviderId, now: number): SwitchWhy {
    const p = this.providers();
    if (p.indexOf(to) < p.indexOf(from)) return 'back';
    const s = this.states.get(from);
    return switchWhy(s?.cause ?? null);
  }

  /** Speak one sentence synchronously (tests and the shared vectors): `attempt` answers for each provider tried. */
  speakSync(now: number, attempt: (id: VoiceProviderId) => VoiceOutcome): { spoke: VoiceProviderId | null; switched: boolean } {
    for (const id of this.candidates(now)) {
      const r = attempt(id);
      this.report(id, r, now);
      if (r === 'ok') return { spoke: id, switched: this.finish(id).switched };
    }
    this.finish(null);
    return { spoke: null, switched: false };
  }
}
