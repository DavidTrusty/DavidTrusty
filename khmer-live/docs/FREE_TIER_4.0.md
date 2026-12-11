# Khmer Live 4.0 — free-tier verification (11 December 2026)

**Target: $0 a month (CLAUDE.md rules 9–13, 17, 20).** This report says what guarantees it, which automated
tests prove each guarantee, and what 4.0 changed. **Automated tests with fake providers only — no real
provider account, quota or bill was looked at.**

## 1. Guarantees and their tests (all run on the 4.0 code, all passed)

| Guarantee | Proven by (server-node / PHP tests, real `php`, fake providers) |
|---|---|
| FREE is the default; FREE never calls a paid provider, even when every free one is used up | `FREE mode never calls a paid provider — not even when every free one is used up`; `FREE never calls a paid provider: not when only a paid one exists, not when the free one fails` |
| Azure S0 (paid plan) never used in FREE | `Azure paid plan is never used in FREE mode` |
| Azure F0: the phone reports its use; at the allowance tokens stop | `Azure free plan: the phone reports its use; at the monthly allowance tokens stop` |
| Per-endpoint FREE rule | text (`text.php: FREE never calls a paid provider…`), segments (3.8), vision (`vision.php: FREE never calls a paid vision provider…`), summaries, language assistant (`3.1: FREE mode never reaches the paid provider in language mode either`) |
| Daily safety limit | `enforces the daily spending limit`; daily listening minutes (`kl_begin` → `limit_reached`) |
| Temporary limits are waited out, never escalated (3.6.1) | `php-continuity.test.ts` (429 `rate_limited`, `KL_BRIEF_WAIT`, never `free_exhausted` for a per-minute block) |
| Gemini Live off unless enabled + key + owner's `billing_disabled => true`; public media only | `is OFF unless enabled, given a key, AND the owner confirmed that billing is disabled`; `public media only: …refused without asking Google` |
| Confidential only to approved providers | five tests across translate, text, vision, summaries, assistant |
| One request per recording, not per sentence | `free recording-based recognition: one translation request per recording` |

## 2. What 4.0 changes for quota

| 4.0 change | Requests | Evidence |
|---|---|---|
| Offline answers (saved phrase / cached translation) | **0** while offline | e2e-40 `offline: no request was attempted` |
| Unknown text while offline | **0**; waits | e2e-40 `offline: still no request` |
| Back online | **exactly 1** for the waiting text | e2e-40 `back online: … by itself, once` |
| Connection lost mid-request | 1 attempt, no retry loop | e2e-40 `connection lost: exactly one attempt` |
| Prompt: name consistency, film forms of address | 0 extra requests; about 100 tokens more in the system prompt (estimate from ≈ 400 characters; cached by providers that cache) | TS = PHP prompt test |
| Offline translation model | **none shipped** (no Khmer model good and small enough — `OFFLINE_FEASIBILITY_4.0.md`) | — |
| Offline OCR packs | none offered in 4.0 (`OFFLINE_FEASIBILITY_4.0.md` §3); a future pack would run on the device, 0 requests | — |
| Website gzip | less data per visit, no provider cost | `PERFORMANCE_4.0.md` |

## 3. Quota audit of existing features (looked for duplicate processing)

| Feature | Finding |
|---|---|
| Text translation | debounce 1.2 s + in-memory cache (3.7); alternatives/romanisation inside the same request |
| Camera | session segment cache, ≤ 8 requests/min, freeze = 0 requests (3.8) |
| Live media, subtitles only | no voice request with Standard (3.9); Gemini voice only muted (no saving — the app says so) |
| Smart Dubbing turn cuts | ≤ 6 extra cuts per minute, Live media + automatic matching only (3.9) — the only feature that can add recognition requests; capped |
| Usage meter (`PhpMeter`) | sends only when something was used (`flush` returns early when empty) |
| Timers | no timer contacts a provider: heartbeat, usage report every 15–20 s only during a session; transcript polling (1.5 s) is a local bridge call; archived calendar reminders are off (`FEATURES.calendar`) |
| Travel phrases | translated once, then answered from the device |

No duplicate request path was found. Not changed in 4.0: the persistent translation memory is used **only
offline**, so an online answer always reflects the current dictionary and style (using it online would save
a few repeated requests but could return an answer made before a dictionary change).

## 4. Hosting

No new hosting, no database requirement, no Node process. Offline packs, if any, would be static files in the
same cPanel folder. The website ZIP stays self-contained (rule 7).
