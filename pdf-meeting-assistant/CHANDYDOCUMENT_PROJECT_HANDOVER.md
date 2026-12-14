# ChandyDocument — project handover

This document contains no passwords, keys or recovery codes. Those exist only in the owner's own records and in
`app/config.php` on the server, which is never committed.

## 1. What it is
ChandyDocument is a Khmer-first document, meeting and news assistant for one owner. It runs in the browser as an
installable app (PWA) on iPad, iPhone, Android and computers, with a small PHP backend.

## 2. Code, branch and versions
- GitHub repository: `DavidTrusty/DavidTrusty`, folder `pdf-meeting-assistant/`.
- Development branch: `claude/pdf-meeting-assistant-uqxz2r`.
- **In production: v3.4.1** (`api/session.php`, checked 7 December 2026). v3.4.2 and v3.4.3 were never deployed.
- **Ready to deploy: v3.5.0, one central library** (`docs/V3.5-CENTRAL-LIBRARY.md`). Release ZIP
  `dist/archive/pdf-meeting-assistant-v3.5.0.zip`, SHA-256
  `9a04e8b4f6a26bc1954474a8b38c31b226e0883af90512a01b2efc9f566bf0d2`. Handover:
  `docs/PRODUCTION-V3.5-UPDATE-HANDOVER.md`. Owner device check: `docs/CENTRAL-LIBRARY-CHECK-KH.md`.
- **Ready to deploy after 3.5.0: v3.5.1, one login** (stay signed in on by default, no second password prompt, plain
  status words). Handover: `docs/PRODUCTION-V3.5.1-UPDATE-HANDOVER.md`. ZIP `dist/archive/pdf-meeting-assistant-v3.5.1.zip`,
  SHA-256 `96ca32af7a58de726bf8700cafdbbd228cfe1ffbb7b16965ae93cca193c86f4a`.
- **v4.0.1 (Android app only, website unchanged):** fixes Ask Chandy AI missing from Gmail's selection menu
  (package visibility). APK `dist/archive/ChandyDocument-v4.0.1.apk`, same app ID and key; see
  `docs/V4.0.1-TEXT-SELECTION-FIX.md` and `docs/PRODUCTION-V4.0.1-UPDATE-HANDOVER.md` (no hosting action).
- **v4.0.2 (Android app only, website unchanged):** Chandy AI from any app — selection menu where Android allows it,
  Share → Chandy AI everywhere, and a new "Chandy AI" Quick Settings tile (one consented screen picture → crop → OCR).
  APK `dist/archive/ChandyDocument-v4.0.2.apk`; hosting only replaces `https://chandyhack.com/download/ChandyDocument.apk`.
  See `docs/V4.0.2-UNIVERSAL-COMPATIBILITY.md` and `docs/PRODUCTION-V4.0.2-UPDATE-HANDOVER.md`.
- **Ready to deploy after 3.5.1: v4.0.0, Chandy AI Anywhere + Android app** (`docs/V4.0-CHANDY-AI-ANYWHERE.md`).
  Website handover: `docs/PRODUCTION-V4.0-UPDATE-HANDOVER.md` (ZIP `dist/archive/pdf-meeting-assistant-v4.0.0.zip`).
  APK `dist/archive/ChandyDocument-v4.0.0.apk` (app ID `com.chandyhack.chandydocument`, signer SHA-256
  `51:AA:82:D9:…:70:19:33`; the keystore is with the owner, never in git). Install, updates and signing:
  `docs/V4.0-ANDROID-INSTALL-AND-UPDATES.md`. Not yet tested on a real Android device.
- **In development: v3.6, the Claude connector** (section 9). Off by default (`claude_connector` => false).
- History: `CHANGELOG.md`. Test results for each release: `docs/TESTING-REPORT.md`.

## 3. Architecture
- `public/` is the web root: `index.php` (app shell), `api/*.php` (JSON endpoints), `assets/js` (ES modules),
  `sw.js` (offline cache), and `.htaccess`.
- `app/` sits outside the web root: `bootstrap.php`, `config.php` (secrets, not in git), `config.sample.php`, and
  `lib/` (Auth, Store, SecLog, Limits, Sync, News*, Claude*, Bridge, Mcp, Totp).
- `storage/` sits outside the web root: JSON files, sessions, sync ciphertext, news editions and usage logs.
- AI: Anthropic API, called only from PHP, with the key in `config.php`. Daily and monthly spending caps apply
  (`Limits.php`).

## 4. Features
- **Documents:** reader for PDF, Word, images and scans; Khmer OCR on the device; pen notes; handwriting;
  selection gestures; Ask AI; compare documents; outline; redaction; read aloud.
- **Library:** encrypted on the device; folders (Drive-style); tags, categories, statuses and classifications;
  recycle bin; versions; bulk import; search; backups; automatic encrypted backups.
- **Meetings:** calendar, reminders, meeting folders, meeting briefings, recording (only when switched on and
  always visible, never secret), transcripts and minutes.
- **Work:** projects and tasks; drafting of official letters, reports and minutes; Knowledge Centre (questions
  across documents).
- **News Centre:** daily Khmer briefing collected by cron, archive, search, saved stories, Ask AI about a story,
  and pictures.
- **Security:** single password, optional two-step sign-in (TOTP plus backup codes), sign-in history, sign out
  everywhere, signed updates, stay signed in per device (v3.4.2).
- **Sync (v3.3+):** end-to-end encrypted sync of everything (v3.4.2 owner decision) across the owner's devices.

## 5. Encryption and sync
- The library key is created on the device and sealed with the password (PBKDF2, 600,000 rounds, WebCrypto
  AES-GCM).
- The server stores only ciphertext for documents, folders, calendar, tasks, drafts, notes and AI history. It
  cannot read them.
- News editions are not encrypted: they are public news stored on the server.
- See `docs/V3.3-ACCOUNT-SYNC.md`, `docs/SECURITY-ARCHITECTURE.md` and `docs/V3.4.2-STAY-SIGNED-IN.md`.

## 6. Hosting requirements
- PHP 8.1+ with curl, mbstring, openssl, json and fileinfo; Apache or LiteSpeed with mod_rewrite; HTTPS.
- Document root: the `public/` folder on its own subdomain. `app/` and `storage/` sit next to it, not inside it.
- `storage/` must be writable by PHP. A cron job runs news collection (`app/bin/news-cron.php`, see
  `docs/V3.4-NEWS-CENTRE.md`).
- Check tool: Settings → Hosting check, and `docs/HOSTING-CHECK.md`.

## 7. Where data is stored
| Data | Place |
|---|---|
| Documents, folders, calendar, tasks, drafts, notes | **Central library** `storage/sync` (ciphertext, authoritative since v3.5) and a device cache (IndexedDB, encrypted) |
| Password hash, two-step secret, sessions, remembered devices | `storage/auth.json`, `storage/totp*.json`, `storage/sessions/`, `storage/devices_*.json` |
| News | `storage/news/` |
| AI usage and costs | `storage/usage*` (metadata only, no content) |
| Claude connector (v3.6) | `storage/claude.json` (token hashes only), `claude_activity.json`, `claude_bridge.json` (temporary, at most 10 minutes) |

## 8. News generation, cron and spending limits
- Cron runs `php app/bin/news-cron.php` every 10 minutes. It collects feeds at the owner's chosen time and writes
  Khmer summaries with AI.
- News caps: `news_daily_budget_usd` 1.50 and `news_monthly_budget_usd` 30.00 by default.
- Global AI caps: `daily_budget_usd` 3.00 and `monthly_budget_usd` 40.00 by default.
- Caps can only be lowered from the app. Raising them needs `config.php`, a hosting change made by the owner.
- Details: `docs/V3.4-NEWS-COSTS.md`, `docs/COST-REPORT.md`.

## 9. Claude connector (v3.6, in development)
The goal is for the owner to manage ChandyDocument by talking to his own Claude in Khmer.
- **Design:**
  - `/mcp` is an MCP server (`public/api/mcp.php`, `app/lib/Mcp.php`).
  - OAuth 2.1 runs on our own site (`app/lib/ClaudeOAuth.php`, `public/api/oauth.php`,
    `public/oauth-authorize.php`), using dynamic registration limited to Claude's callback address, PKCE S256,
    1-hour tokens and rotating 30-day refresh tokens.
  - The owner approves on our page with the password (and the two-step code when it is on), and ticks what Claude
    may do.
  - A password change, "Disconnect" or switching Claude off ends every connection.
- **Encrypted data:** the server cannot read it, so Claude's library, calendar, task and draft requests go through
  the **device bridge**:
  - The open, signed-in app with Settings → Claude → "Allow Claude on this device" collects the request
    (`api/claude.php`), does the work locally (`public/assets/js/claudebridge.js`) and returns only the answer.
  - Confidential and restricted documents are never sent (count only).
  - Reading a document's text, deleting or cancelling events, renaming folders and moving more than 3 documents
    always ask the owner on the device. An optional setting asks before every change.
  - There are no tools for deleting documents, code, hosting, passwords, keys, backups or spending increases.
- **Status (honest):** all code for this is written and lints clean.
  - The metadata, the 401 challenge and registration were checked by hand on a local server.
  - The new end-to-end test `tests/e2e-claude.cjs` was run once: 1 of 18 steps passed. The failures were not yet
    diagnosed. One cause is in the test script itself (the authorize request is refused as `invalid_request`).
  - Next session: fix the test and code until 18/18 pass, register the suite in `tests/suites.mjs`, run
    `security.sh`, then try with a real Claude account (Customize → Connectors → Add custom connector →
    `https://<site>/mcp`).
  - Deployment caveat: each waiting Claude request holds a PHP worker for up to 40 seconds; check the hosting plan's
    process limit.

## 10. Confidentiality restrictions
- Restricted documents never go to any AI. Confidential documents go to Ask AI only after a question to the owner,
  and never to the Claude connector.
- No real government documents, recordings or extracted text in git, tests or screenshots.

## 11. Backup and recovery
- Settings → Library offers encrypted backups (manual, daily or weekly) to a file or folder, plus restore and backup
  check. Sync also keeps a server copy (ciphertext).
- **Server:** a cPanel backup of `storage/` and `app/config.php` before every update.
- **Lost password:** the encrypted library cannot be opened without it. Keep the password and the two-step backup
  codes in a safe place. They are not in any document here.
- Details: `docs/DEPLOYMENT-ROLLBACK-PLAN.md`, `DEPLOYMENT_AND_ROLLBACK_GUIDE.md`.

## 12. Known limitations
- The v3.6 Claude connector is unfinished (section 9).
- The connector needs an open device for anything encrypted.
- iOS limits background reminders and web push.
- WebKit test suites run only through GitHub Actions (pending, #77).
- A real paid model comparison (#52) is waiting for approval.
- "Larger text" is currently a setting for AI answer text only (A, A+, A++); larger text everywhere would be a
  feature request.

## 13. How future updates are made
See `DEPLOYMENT_AND_ROLLBACK_GUIDE.md`. In short:
1. Make the change on a branch in a Claude Code session.
2. Run targeted tests.
3. Bump the version and build the ZIP plus SHA-256.
4. Write a handover.
5. The owner approves.
6. Back up the server.
7. Deploy (by the hosting session or the owner).
8. Check.
9. Roll back if needed.
