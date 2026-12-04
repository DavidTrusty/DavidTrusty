# ChandyDocument v3.0 — security architecture

Scope: the application in this repository as of the v3.0 release candidate. Statements are about the code and the
automated tests; nothing here has been audited by a third party, and the application is **not** certified or
approved for classified government information. Real-device and production checks still outstanding are listed at
the end.

## 1. Where data lives

| Data | Where | Protection |
|---|---|---|
| Documents, extracted text, annotations, AI answers, notes, calendar, projects, tasks, drafts, templates, meeting recordings | the browser's IndexedDB on each device (`mas-vault`) | AES-GCM-256 with a random data key (section 3) |
| The same data when sync is on | the hosting server (`storage/sync/…`) | encrypted on the device before upload with keys the server never receives (section 5) |
| Password hash, sessions, rate-limit counters, AI usage log | the hosting server (`storage/`, outside the web root) | Argon2id (bcrypt where Argon2id is missing); logs hold counts, timings and costs — never document text |
| Anthropic API key | the server configuration file only | never sent to the browser, never committed |
| Recovery code (sync) | shown once on the device, written down by the owner | never stored on the server |

## 2. Authentication and sessions

- One owner password, set through `setup.php` with a separate one-time setup key. Minimum 10 characters.
- Hash: PHP `password_hash` with Argon2id (bcrypt fallback), rehashed automatically when the algorithm improves.
- Wrong passwords: per-address and global counters; after `login_max_attempts` (5) the account locks for
  `login_lockout_minutes` (15), doubling on each repeated lockout up to 24 hours. Settings password checks use the
  same counters (a v2.1 fix: they no longer reset them). Timing is equalised for unknown state.
- Optional two-step sign-in (RFC 6238 authenticator codes) with single-use backup codes; codes are throttled like
  passwords and cannot be reused.
- Optional unlock with fingerprint/face per device (WebAuthn PRF): the authenticator releases a secret that unwraps
  the vault key on that device only; switched off automatically after a password change. Tested only with a
  *virtual* authenticator — real Touch ID / Face ID / Android need device tests.
- Sessions: `HttpOnly`, `Secure` (HTTPS), `SameSite=Strict` cookie; ID regenerated at sign-in; idle timeout 30 min,
  absolute 12 h; the screen locks after 10 min without activity and a locked open document is wiped from memory
  after 60 min.
- Every state-changing request needs a CSRF token bound to the session.

## 3. Encryption on the device (the vault)

Standard WebCrypto only — no home-made algorithms.

- Data key: 32 random bytes, AES-GCM-256. Every stored value is encrypted with a fresh 12-byte IV and its record
  name as additional authenticated data, so values cannot be swapped between records unnoticed.
- The data key is wrapped with a key derived from the password: PBKDF2-SHA-256, 600 000 iterations, random salt.
- Changing the password re-wraps the data key (documents are not re-encrypted; nothing is lost).
- Locking drops the data key and every decrypted copy kept by the screens (documents, drafts, tasks, Knowledge
  Centre texts); signing in again decrypts them on demand. Recording in progress is stopped and saved first.
- The server cannot read the vault: it never receives the password-derived key or the data key.

## 4. Backup and recovery

- *Make a backup* produces one encrypted file (the vault's wrapped key + encrypted records). Restoring asks for the
  password the backup was made with. Backups from v1.6 onwards restore in this version, and a v1.8 backup restores
  in the released v1.7.0 (tested in `e2e-compat-v16/v17` and the upgrade matrix).
- Original local data is never deleted by an update, a sync migration or a restore. "Free up space" removes this
  device's copy of a document only after the server has confirmed every encrypted piece.
- Lost password without a backup or sync recovery code = data cannot be recovered. This is deliberate (the server
  cannot decrypt) and is explained in the Khmer user guide.

## 5. Synchronisation (off until the owner turns it on)

- Library Key (LK): 32 random bytes made on the first device. HKDF-SHA-256 derives the wrapping key; each record
  has its own random item key (AES-GCM), wrapped by it; both are bound to the record name.
- File pieces: AES-GCM with a key from HKDF(LK, SHA-256 of the piece), so identical pieces are stored once without
  revealing content. Names, titles, notes, meetings, tasks, drafts are all inside encrypted records.
- Joining another device: either the recovery code (28 characters, shown once, confirmed by typing its end) or
  pairing — ECDH P-256 between the two devices with a 6-digit comparison number shown on both before LK is sent;
  guessing limited to 10 wrong codes per 10 minutes.
- Removing a device cuts its server access immediately; the app then offers to change LK (key rotation, tested
  including interruption at each stage).
- Conflicts: three-way merge per item; when two devices change the same text, both versions are kept and the
  replaced text is shown in the conflict list — never silently overwritten.
- Tests check that server files contain no readable title, note, meeting, task, draft, document text or recovery
  code (`e2e-sync`, `e2e-workday`, `sync-api`).

## 6. Confidentiality controls and AI permissions

- Each document has a classification: normal / internal / confidential / restricted. Projects add a rule
  normal / ask / never. The **stricter** of the two applies, checked in one place (`ai.js`) that every AI feature
  goes through (ask, compare, chat, handwriting, overview, search ranking, Knowledge Centre, tasks, writing).
  - confidential → the app names the document and asks before sending (remembered 15 minutes);
  - restricted / never → not sent at all; features say what was left out.
- Only the passages needed are sent (e.g. Knowledge Centre ≤ 16 passages, ≤ 26 000 characters, enforced by the
  server too). Answers must quote their sources; quotes are checked on the device and invented ones are flagged.
- Document text is treated as data: wrapper tags inside documents are neutralised before they reach the model, and
  the prompts instruct the model not to follow instructions found in documents (`tests/security.sh`, AI robustness
  suites).
- External AI, cloud sync and third-party sending are three separate permissions. No integration with another
  provider (Google, Microsoft, Telegram, speech services) is active without configuration and approval.
- Server limits: daily and monthly AI budgets, requests per minute and per day.
- Meeting audio recording: off by default (`allow_recording`); the site sends `Permissions-Policy: microphone=()`
  unless the owner switches it on; recording never starts without a confirmation and shows an indicator on every
  screen; audio is stored encrypted on the device, never uploaded or synced.
- Redaction makes a new picture-only PDF and verifies the result has no text, fonts, annotations or metadata; the
  check rejects a file that still contains text.
- Visual "status" labels (approved / final) are this app's labels, not digital signatures; the app says so.

## 7. Transport and browser hardening

HTTPS forced (HSTS); strict Content-Security-Policy (scripts from this site only; Google picker hosts only when that
optional feature is configured); `X-Frame-Options: DENY`; `Permissions-Policy` limiting camera to this site (scanner)
and microphone/location off; no third-party scripts or CDNs (PDF.js, Tesseract OCR and fonts are self-hosted).
The service worker caches only the application shell and OCR files — never document content.

## 8. Remaining risks (honest list)

1. A compromised or malicious device/browser (malware, extensions) can read what the owner sees. Out of scope for a
   web app; keep devices updated and use a dedicated browser profile.
2. The hosting account (shared cPanel) holds the password hash and encrypted sync data. A full server compromise
   cannot decrypt documents but could serve modified JavaScript to steal the password at the next sign-in. Mitigation:
   strong cPanel credentials and 2FA, file-change monitoring, backups; a native app with signed code would remove this
   class of risk.
3. Text sent to the AI provider is processed by Anthropic under its API terms. Classification rules limit what is
   sent; the owner decides which documents may be sent at all.
4. No external penetration test or code audit has been done.
5. Physical-device behaviour (biometric unlock, iOS storage eviction, offline opening on iPad, reminders) is tested
   only in emulators.
6. Losing the password, backups and recovery code together means permanent loss of data — by design.
