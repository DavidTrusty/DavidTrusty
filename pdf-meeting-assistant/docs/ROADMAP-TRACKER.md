# ChandyDocument master roadmap tracker (v2.0 → v3.0)

Status words: **Planned** · **In development** · **Implemented** (code exists) · **Tested** (automated, emulated) ·
**Passed** (all its tests pass in a full regression) · **Needs device test** (physical hardware) · **Blocked**
(external dependency) · **Needs approval**. "Simulated" is always written where an AI or service is mocked.

| Version | Theme | Status |
|---|---|---|
| v2.0 | Calendar, reminders, schedule reading | Passed (emulated, simulated AI) · Needs device test · Needs approval to deploy · real-API model comparison Blocked (no key) |
| v2.1 | Secure cross-device sync | Tested (local, synthetic data) — physical-device tests and deployment **Require approval / devices** |
| v2.2 | Intelligent document management, Khmer OCR | In development — design in docs/V2.2-DESIGN.md; on-device OCR (Tesseract.js) **Requires approval** |
| v2.3 | AI Knowledge Centre (whole-library questions, retrieval, citations) | Planned |
| v2.4 | Project workspaces, multi-document reading, PDF tools | Planned |
| v2.5 | Personal AI secretary (briefings, tasks, follow-ups) | Planned |
| v2.6 | Official document writing and editing | Planned |
| v2.7 | Meeting intelligence (recording, transcription, minutes) | Planned |
| v2.8 | Integrations and device expansion | Planned |
| v2.9 | Full quality and security review | Planned |
| v3.0 | Integrated release | Planned |

## v2.1 — secure sync

| Feature | Status | Notes |
|---|---|---|
| Hosting capability check (PHP, SQLite, limits, disk) | Implemented in v2.0 (⚙ → hosting check) | real figures from the host: **Blocked** (owner) |
| Server sync API (devices, records, pieces, versions, bin, quota) | Tested | `tests/sync-api.mjs`: 47/47 (local PHP 8.2 lane, synthetic data, two simulated devices); off by default → 403 `sync_off` |
| Client encryption (Library Key, item keys, recovery code) | Tested | WebCrypto only; `tests/unit/sync.test.mjs` 8/8; server files checked to hold no plaintext |
| Device pairing (ECDH + comparison code) | Tested | e2e-sync step 7 (two browser contexts); guessing limited to 10 wrong codes / 10 min |
| Sync engine (incremental, offline queue, retry, resume) | Tested | `tests/sync-engine.mjs` 28/28; changes are retried on the next run (every 3 min, on save, on reconnect) |
| Three-way merge and conflict list | Tested | conflict screen in Settings (not yet covered by a browser test) |
| Migration of existing local libraries (preview, backup first, no deletion) | Tested | synthetic data only; read-back check after the first upload; real libraries: **Needs approval** |
| Selective offline (cloud-only documents downloaded on open) | Tested | e2e-sync step 5 (101-page PDF) |
| Device list and revocation | Tested | Removing a device cuts its server access at once (sync-api, e2e-sync step 8); the app then offers a key change |
| Sync status indicator | Implemented | header chip + Settings line |
| Unlock with fingerprint / face (WebAuthn PRF) | Tested — **Requires physical-device testing** | Off by default, per device. `tests/e2e-bio.cjs` 7/7 with Chromium's *virtual* authenticator (turn on, unlock, not-verified refused, switched off after a password change, stale password dropped). Real Touch ID / Face ID / Android fingerprint / Windows Hello: not tested. Devices without the PRF extension say so and stay on the password |
| Changing the sync key (key rotation) | Tested | Settings → Change the sync key (also offered after removing a device). `tests/sync-engine.mjs` section 8b (14 checks incl. both kinds of interruption), `tests/sync-api.mjs` 8b (3 refusals), e2e-sync step 8b through the real screens. Synthetic data only |
| Two-step sign-in (authenticator app codes, RFC 6238) | Tested | Off until turned on in Settings. `tests/totp-test.php` 20/20 RFC vectors; `tests/e2e-totp.cjs` 8/8 (turn on, sign in, wrong / reused code refused, backup code once, code guessing locked out like passwords — also when alternated with the right password in Settings — turn off). Protects the **server** sign-in only, not offline unlocking of a device that already holds its documents. A real authenticator app on a phone: **Needs device test** |
| Deployment of sync to chandyhack.com | Needs approval | also needs the authorisation decision |

(Later versions get their own tables when they start.)
