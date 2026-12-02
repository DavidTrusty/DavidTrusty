# Security

This document describes controls that **exist in the code today** and what is **outstanding**. KH GoPay has had **no independent security review or penetration test** and holds **no certification** (PCI DSS or otherwise). Nothing here is a compliance claim.

## Implemented controls

| Area | Control | Where |
|---|---|---|
| Card data | API accepts provider tokens only; strict schema rejects `pan`/`cvv`/extra fields; no DB column can hold a PAN; demo accepts published test cards only and tokenises on the device | `modules/account.ts`, `features/tokenizer.ts` |
| Authentication | 6-digit passcode, scrypt-hashed; weak codes refused; uniform errors + timing equalisation against account enumeration | `modules/auth.ts` |
| Lockout | 5 failures → 15-minute lock + risk alert (customers and admins) | `checkPasscode`, admin login |
| Sessions | Opaque tokens stored as SHA-256; 15-min access; rotating refresh; reuse of an old refresh token revokes the session and raises a high alert; per-device list and revoke | `sessions` table |
| Payment confirmation | Single-use, session-bound step-up token required for every payment; biometric = Ed25519 challenge signature | `/v1/auth/step-up` |
| App lock | Restored sessions start locked; relock after 60 s in background | `LockScreen.tsx` |
| Device storage | Tokens and device key in Keychain/Keystore via SecureStore (`WHEN_UNLOCKED_THIS_DEVICE_ONLY`) | `lib/storage.ts` |
| Tamper resistance | Quotes immutable (trigger); payment body carries only `quoteId`; state transitions validated in code and by trigger; ledger/events/audit append-only | `001_init.sql` |
| Idempotency | Mandatory `Idempotency-Key`; unique per user; concurrent duplicates return the same payment; same key + different quote → 409 | `engine.create` |
| Duplicate / velocity | Same recipient+amount warning window; per-payment, daily and velocity limits (lower when identity unverified) | `engine.checkRisk` |
| Webhooks | HMAC-SHA256 over raw body + timestamp, 5-min tolerance, event-id de-duplication, stale events ignored, invalid signatures alert | `modules/lab.ts`, `lib/crypto.ts` |
| API hardening | zod validation everywhere, 64 KB body limit, global + strict per-route rate limits, helmet headers, `no-store`, CORS allow-list, generic 500s | `app.ts` |
| Logging | Authorization headers and sensitive keys redacted; card-number patterns scrubbed; audit log for sensitive actions | `lib/redact.ts`, `lib/audit.ts` |
| Admin | Separate credentials and sessions; RBAC (viewer/support/compliance/admin); token kept in httpOnly SameSite=Strict cookie behind a path allow-listed proxy; contact details masked; no ledger/status editing endpoints | `modules/admin.ts`, `apps/admin` |
| Environments | Database stamped per environment; lab routes 404 outside demo; production gated ×4 and has no adapters | `config.ts`, `lib/db.ts` |
| iPhone preview / OTA | Ad hoc build installable only on registered devices; updates are delivered by EAS Update to channel `preview` and only to builds with the same runtime version. Update bundles contain app code only (no API secrets: `.env` files are git-ignored and never bundled). The server address is user-set, stored on the phone, and checked against `/v1/config` before saving. Plain HTTP is allowed only to local-network addresses (`NSAllowsLocalNetworking`; IP literals are outside ATS). Demo mode unchanged. | `apps/mobile/app.json`, `eas.json`, `lib/serverUrl.ts` |
| Receipts | Content built server-side from stored records (the PDF HTML and the JPG model come from the same `ReceiptModel`; the app only lays out the JPG), payer-only access, merchant-controlled text HTML-escaped, no customer name/contact/identity data, card masked; demo receipts carry a watermark, a DEMO stamp and a not-paid notice in both PDF and JPG | `modules/receipts.ts` |
| Rates | Payments refuse stale non-demo rates (`RATES_STALE`); offline cached rates on the phone are display-only | `modules/rates.ts` |
| KYC | Simulated: no passport or selfie image is uploaded or stored; API has no field for one | `modules/account.ts` |

Production activation phrase (documented deliberately, it is a tripwire not a secret): `PRODUCTION_OWNER_APPROVAL=I-THE-OWNER-APPROVE-REAL-MONEY-PAYMENTS`, plus `PRODUCTION_ENABLED=true`, `PRODUCTION_SECURITY_REVIEW_REF`, `PRODUCTION_REGULATORY_APPROVAL_REF` — and even then the API refuses to start until production adapters are written.

## Local device testing (Phase 12)
`npm run demo` binds the database and admin dashboard to 127.0.0.1, sets `ADMIN_API_LOCAL_ONLY=true` (admin routes return 404 to any non-loopback caller; `X-Forwarded-For` is ignored unless `TRUST_PROXY=true`), generates a random webhook secret and admin password into the git-ignored `apps/api/.env`, and exposes only the customer API (4000) and Expo (8081) to the local network. Traffic between phone and computer is unencrypted HTTP: acceptable for fictional demo data on a private network, not for anything else. The testing-laboratory routes are part of the customer API in demo mode and are therefore reachable from the same Wi-Fi (they require a signed-in demo user, except the list of demo accounts and their shared demo passcode).

## Known gaps before any real payment (not exhaustive)

- **TLS**: the dev API is plain HTTP on the LAN. Production needs TLS 1.2+ at a load balancer; consider certificate pinning in the app.
- **Secrets management**: `.env` files only. Needs a managed secret store, rotation, separate DB roles (the app role should not own the tables; revoke `TRIGGER`/DDL).
- **Rate limiting** is in-memory per process; needs a shared store (Redis) and edge/WAF protection.
- **Device integrity**: no jailbreak/root detection, App Attest / Play Integrity, or screenshot protection on sensitive screens.
- **Web build** stores the session in `sessionStorage` — development/testing only; never ship it.
- **Passcode** is 6 digits; consider device binding + server-side attempt throttling per device, and a recovery flow (none exists).
- **OTP delivery**: no SMS/e-mail gateway; demo returns the code in the response.
- **Sanctions/AML screening, real KYC, transaction monitoring rules, data-retention and privacy notices**: architecture hooks only (alerts table, KYC statuses, limits).
- **PCI DSS scope**: to be determined with the acquirer. Using a provider-hosted card form/SDK is intended to keep card data out of our systems, but scope is assessed by a QSA, not by us.
- **3-D Secure / SCA**: not implemented; comes with the card provider.
- **Fraud model**: simple thresholds only.
- **Dependency audit**: `npm audit` reports advisories in transitive dev tooling; not yet triaged.
- **Backups, DR, monitoring/alerting, key ceremony, incident response**: not set up.

## Reference frameworks used as checklists
OWASP API Security Top 10 and OWASP MASVS were used as design checklists. This is self-assessment only.
