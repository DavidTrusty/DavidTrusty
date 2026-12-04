# ChandyDocument — project handover (read this first in a new session)

Keep this file current at the end of every phase. It is the single place that says where the project stands.

## 1. Where things are

| | |
|---|---|
| Repository | `davidtrusty/davidtrusty`, folder `pdf-meeting-assistant/`, branch `claude/pdf-meeting-assistant-uqxz2r` (push only there; no PR unless asked) |
| Live site | https://chandyhack.com — **runs v1.8.2** (confirmed by a public read-only check on 4 Dec 2026, `tools/verify-live.sh`: 38 OK, 0 failed); **never deploy without written approval** |
| Released / approved | the live API reports **v1.8.2** (4 Dec 2026). Earlier notes said v1.9.0 had been deployed — the live site does not show that; trust the live check. v2.0.0, v3.0.0 and v3.1.0 are release candidates, **not deployed** (packages in `dist/archive/`) |
| Current work | **v3.1.0 release candidate prepared, not deployed** (completion round on top of v3.0.0). Package `dist/archive/pdf-meeting-assistant-v3.1.0.zip` (SHA-256 in the `.sha256` file beside it), preview `preview/dist/chandydocument-preview-v3.1.html`. Owner decisions: `docs/DECISIONS.md`; staging steps: `docs/STAGING-PLAN.md`; totals: `docs/V3.0-FEATURE-COMPLETION.md` §0. v3.0.0 package kept in `dist/archive/` |
| Never touch | live.chandyhack.com, vb.chandyhack.com, dnethmanagement.com, any other site; account-wide PHP settings |

## 2. Architecture (short)

- **Client**: vanilla ES modules in `public/assets/js/`, no build step for the app. PDF.js for documents. Service
  worker `public/sw.js` (cache `mas-v<version>`) + update keeper `update.js` (never forces a reload during work).
- **Server**: PHP 8.2 on GoDaddy cPanel. `public/` is the web root; `app/` (code, `config.php`, Composer vendor) and
  `storage/` (sessions, usage, sync data) are outside the web root. Endpoints in `public/api/*.php`, each calls
  `api_boot()`; POSTs use `require_post_json_csrf()` (same-origin + CSRF header + JSON) and `Auth::requireAuth()`.
- **AI**: Anthropic PHP SDK, key only in `app/config.php` on the server. Structured outputs; streaming for answers.
- **Local storage**: IndexedDB `mas-vault` (stores meta/docs/blobs/state/kv), AES-GCM-256 with a random data key
  wrapped by PBKDF2-SHA-256 (600k) from the app password (`vault.js`). Documents are written in one transaction.
  **DB_VERSION stays 1** so older versions can still open it after a roll-back (new data goes into `kv`).
- **v2.1 sync**: see docs/V2.1-SYNC-ARCHITECTURE.md and §5 below. Security overview for v3.0: docs/SECURITY-ARCHITECTURE.md.

## 3. Rules that always apply (from the owner)

- No deployment, no purchases, no changes to other sites, no irreversible production migration without approval.
- Real ministry documents never go to the server or to external services without the owner's authorisation;
  development and tests use synthetic documents only. Real example letters are never committed.
- Never hardcode the password or the API key anywhere (code, docs, previews, tests). Never ask for them in chat.
- No sensitive content in logs. Preserve every existing document, note, annotation, conversation, calendar entry,
  setting and key; never silently overwrite or delete.
- Only reviewed cryptography (WebCrypto: AES-GCM, HKDF, HMAC, ECDH P-256, PBKDF2). Nothing home-made.
- Never claim physical devices, the real API or production were tested unless they were. Never fake results.
  Never claim the AI "learns". Do not weaken tests to pass; justify and document every test change.
- Commit messages end with the Co-Authored-By / Claude-Session lines given by the session; no model names in the repo.

## 4. How to test

- Unit: `for f in tests/unit/*.test.mjs; do node --test $f; done`
- One suite on its own lane: `bash tests/run-local-port.sh 5` then `BASE=http://127.0.0.1:8350/ STORE=/tmp/mas-lane-5 node tests/<suite>.cjs`
- Day to day: `node tests/run.mjs --changed` (suites affected by the changed files + the security / encryption /
  sync / data-integrity set, 3–13 min). `--suite '<regexp>'`, `--area <name>`, `--list`. See docs/TESTING-STRATEGY.md.
- Checkpoints only: `node tests/run.mjs --full` then `bash tests/run-sweep.sh /tmp/sweep` (28 profiles). Deferred
  suites are listed in docs/ROADMAP-TRACKER.md → "Deferred tests".
- WebKit needs `PLAYWRIGHT_BROWSERS_PATH=/tmp/claude-0/pwk/browsers` in this container.
- Make sure no server from an interrupted run still holds a port (`ps aux | grep "php -S"`).
- Preview: `ESBUILD_FROM=/tmp/claude-0/build/package.json node preview/build-preview.mjs`, tests `preview/test-preview*.cjs`.
- Release ZIP: `bash tools/make-release-zip.sh`; smoke-test a fresh unpacked copy with its own store per suite.

## 5. v2.1 sync — decisions

| Decision | Choice | Why |
|---|---|---|
| Server index | SQLite (PDO) file in `storage/sync/` | one user, no DB set-up in cPanel; `pdo_sqlite` is standard; MySQL can be added later |
| Content | records and file pieces encrypted on the device; server stores ciphertext only | end-to-end encryption |
| Keys | Library Key (random 256-bit) → HKDF sub-keys (wrap, mac, auth); per-record random item keys | standard key hierarchy |
| Server object names | HMAC(mac key, local item key) | same item = same name on every device, reveals nothing |
| Device registration | site session **and** proof of the Library Key (HKDF auth key; server stores its SHA-256) | a stolen site password alone cannot add a device |
| New device | printed recovery code, or pairing (ECDH P-256 + 6-digit comparison code) | |
| Conflicts | three-way merge per field / per item id; real conflicts keep both values in a conflict list | never silent loss |
| Deletion | server keeps a 30-day bin and previous versions | recoverable |
| Local sync state | in the vault's `kv` store under `sync:` keys (no IndexedDB version change) | roll-back to v2.0 keeps working |
| Key change | two-step server change (`rotate-begin` / `rotate-commit`), re-upload staged under `sync:new:` | the server always keeps one complete copy some key can open; interruption is safe |
| Two-step sign-in | RFC 6238 TOTP in `app/lib/Totp.php`, secret in `storage/totp.json` (0600), backup codes hashed | standard authenticator apps; no SMS or e-mail service needed (no cost, no third party) |
| Fingerprint / face unlock | WebAuthn PRF wraps the password on the device (`public/assets/js/biometric.js`, localStorage `mas.bio.v1`) | no server change; unlocking reuses the normal sign-in, so 2FA and limits still apply |

## 5b. v2.2 document management — decisions

| Decision | Choice | Why |
|---|---|---|
| Where the new fields live | optional fields in the document's details (folder path, tags, category, status, classification, docDate, origName, sha256, versionOf/version/currentAt, binnedAt) | already encrypted and synced by v2.1; no IndexedDB version change; old builds ignore them |
| Extracted text | vault `kv` entry `text:<id>` (`{t, source, at}`), encrypted, this device only, written when the indexer finishes reading a saved document | suggestions and related documents work offline without re-reading files; not synced (can be rebuilt on each device) |
| Suggestions | on the device only (`docintel.js`: keyword table, date/number/subject parsers, character 3-grams — Khmer has no spaces) | no document content leaves the device for organisation |
| Versions | linked documents; current = latest `currentAt` | merges cleanly between synced devices; nothing is ever overwritten or deleted |
| Recycle bin | `binnedAt` field (syncs); permanent delete = the existing `vault.deleteDoc` (sync tombstone) and the text entry | restore works on every device; deletion is always a separate confirmed step |
| Bulk import | `bulkimport.js` ImportQueue: one file at a time, hash before saving, errors per file, pause/cancel; re-choosing the same files continues (recognised by hash) | no import state to persist or migrate; an interruption loses at most one file |
| Text reading queue | `bulkimport.js` TextQueue, runs only on the library screen while unlocked, `text:<id>` with `source:'none'` marks documents needing OCR; documents that fail to read are skipped for the session | no background work while reading or in a meeting; the app's auto-lock is never kept open by it |
| On-device OCR | Tesseract.js 7 vendored unmodified (`public/assets/vendor/tesseract/`, `tools/vendor-tesseract.md`), `ocr.js` loads it lazily with local paths and `workerBlobURL:false`; per-device setting `mas.ocr` (off by default); results in the same `text:<id>` entry with `source:'ocr'`, `ocrAt`, `ocrPages`, `uncertain`, `unreadable`, `ocrConf` | approved by the owner (on-device, self-hosted, ~10–20 MB). Nothing leaves the device, so allowed for every classification; not in the shell precache (devices download it only when switched on); SW cache `mas-ocr-tesseract-7.0.0` survives app updates |
| AI rules by classification | one check in `ai.js` (`setAiGuard`) before any request that carries the open document; restricted → refused locally, confidential → confirmation naming the document (15 min) | cannot be bypassed by a new button that forgets the rule; the label changes processing only, it is not presented as security |

## 5c. v2.3 Knowledge Centre and v2.4 workspaces — decisions

| Decision | Choice | Why |
|---|---|---|
| Library-wide search | no stored index; the encrypted `text:<id>` entries are read into memory when the screen opens (`klib.js`: BM25 over whole terms and 3-character pieces) and dropped on lock | nothing new to migrate, sync or leak; 2 000 letters search in tens of ms |
| Meaning-based search | not embeddings; optional wider terms from the **question only** (`search-expand.php`) | embeddings would send every document to a service, or need a large on-device model (docs/V2.3-DESIGN.md) |
| What the AI sees | ≤ 16 passages picked on the device (`knowledge.php` enforces the limits), numbered; answers must cite number + quote | cost, confidentiality, verifiable citations |
| Quote checking | on the device, against the passage that was sent (`verifyQuote`) | an invented quote is visible to the reader |
| Projects and tasks | one encrypted vault entry `work` (`{projects, tasks}`), every item has an id; synced like the calendar (`KV_SYNCED`) and merged item by item | no IndexedDB change; old builds ignore it |
| Documents in a project | the project holds document ids; the document is not changed | one document in several projects; unlinking can never delete |
| Project AI rule | `strictest(document label, projects)` in the single AI check (`app.js` `aiPerm`) and in the Knowledge Centre | no second place to forget the rule |
| Advanced search | `workcore.advMatch` over details + stored text + saved state text, on the device | no register of people or institutions exists, so those are text matches and are labelled as such |
| Test runs | targeted by changed files, snapshot copy, full regression only at checkpoints | owner's instruction; docs/TESTING-STRATEGY.md |

## 5d. v2.5 – v3.0 — decisions

| Decision | Choice | Why |
|---|---|---|
| Briefings (Today / evening / weekly) | built on the device from saved items, no AI | free, instant, nothing invented |
| AI task suggestions, minutes, consistency | every item carries a quote checked on the device; unverifiable items unticked; nothing added without confirmation | no invented decisions or tasks |
| Writing | drafts/templates in the encrypted `kv:write` record, synced like projects; Word export is a minimal 3-part .docx made in the browser | no Word library needed; not claimed as full Word compatibility |
| Redaction | pages re-rendered to pictures with black boxes, new picture-only PDF, re-opened and checked for text/metadata | removes the underlying text for real |
| Recording | off by default (`allow_recording`), consent each time, indicator on every screen, encrypted on the device, never synced or uploaded | privacy; transcription needs a separate approved service |
| Text on second devices | extracted text is not synced; `library.ensureText` downloads a cloud-only document and reads its text when a feature needs it | keeps sync small; found by the v2.9 working-day test |
| Version | 3.0.0 (release candidate). The release-zip script reads only digits, so no "-rc" suffix | — |

## 6. Status, open items and known limitations

**v3.0 (latest):** all roadmap phases that need no approval are implemented and tested in emulated browsers with
simulated AI; release documents are in `docs/` (feature completion, security architecture, cost report, Khmer user
guide, deployment & rollback plan, testing report). Open owner decisions: deployment; real-API test key; enabling
sync with real documents; recording; pdf-lib (PDF tools); Word-editing / PowerPoint libraries; speech service;
v2.8 integrations; Cambodian holiday list. Outstanding physical-device tests: docs/DEVICE-CHECKLIST.md.


v2.1 state (this session): sync, pairing, conflicts, migration, two-step sign-in, fingerprint/face unlock and key
change are implemented and tested on local lanes with synthetic data. **Requires physical-device testing:**
fingerprint/face unlock on real phones/tablets (only Chromium's virtual authenticator was used) and a real
authenticator app. **Not deployed**; `sync_enabled` stays false until the owner approves.

v2.2 step 1 (this session): organisation fields, nested folders, bin, versions, on-device suggestions, related
documents and AI rules by classification are wired into the library and tested (`tests/e2e-docmgmt.cjs`, Chromium
tablet and WebKit iPad emulation, mock AI). Step 2 (bulk import and on-device text reading) is also tested (`tests/e2e-bulk.cjs`). Step 3, on-device
Khmer/English OCR (approved by the owner) and search inside the documents' text, is tested on synthetic scans
(`tests/e2e-ocr.cjs`, Chromium tablet and WebKit iPad emulation; accuracy figures in ROADMAP-TRACKER item 15).
**Requires physical-device testing:** OCR speed and memory on the real tablet/phone, and real photographed letters.
Next for v2.2: timelines / recent screen, *Keep on this device*, one-tap version compare. Known gaps: Compare checks the
classification of the open document only; related-document search reads the stored text of every document each
time (fine for hundreds, to be cached before thousands). Encrypted backup files include the stored text. Playwright 1.63 cannot upload files from paths with Khmer characters (hangs / 0-byte files) — tests use ASCII paths on disk.

See docs/ROADMAP-TRACKER.md (always current). Open decisions for the owner: hosting check figures, authorisation to
keep encrypted official documents on the shared host, recovery-code arrangement, real API key for the model test.
