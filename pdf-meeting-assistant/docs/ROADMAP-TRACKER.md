# ChandyDocument master roadmap tracker (v2.0 → v3.0)

Status words: **Planned** · **In development** · **Implemented** (code exists) · **Tested** (automated, emulated) ·
**Passed** (all its tests pass in a full regression) · **Needs device test** (physical hardware) · **Blocked**
(external dependency) · **Needs approval**. "Simulated" is always written where an AI or service is mocked.

| Version | Theme | Status |
|---|---|---|
| v2.0 | Calendar, reminders, schedule reading | Passed (emulated, simulated AI) · Needs device test · Needs approval to deploy · real-API model comparison Blocked (no key) |
| v2.1 | Secure cross-device sync | Tested (local, synthetic data) — physical-device tests and deployment **Require approval / devices** |
| v2.2 | Intelligent document management, Khmer OCR | In development — steps 1–3 (organisation, bin, versions, suggestions, AI rules by classification, bulk import, on-device text reading, on-device Khmer/English OCR approved and built, search inside text) Tested on local lanes; not deployed |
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

## v2.2 — intelligent document management and Khmer OCR

Design: docs/V2.2-DESIGN.md. No storage migration (new optional fields in the encrypted document details; the
extracted text is a new encrypted `text:<id>` entry, kept on the device only). Synthetic documents only.

| Spec item | Status | Notes |
|---|---|---|
| 1 Smart folders (nested, favourites) | Tested (rules) / Implemented (screen) | `A/B/C` paths ≤ 4 levels, chips with › parent and ↳ sub-folders; `docmeta.test.mjs`. Project associations and folder *suggestions*: Planned (v2.4 workspaces / bulk import) |
| 2 Automatic naming, original name kept, confirm before renaming | Tested | Suggestions dialog: rename is **unticked** by default; `origName` stored on save and never overwritten. e2e-docmgmt step 5 |
| 3 Categorisation (13 official forms + other) | Tested | on-device Khmer/English keyword table (`docintel.js`), shown with the matched words; e2e step 5 (synthetic invitation) |
| 4 Suggested and custom tags | Tested | suggestions add, never remove manual tags; ≤ 30 tags, de-duplicated (e2e step 4) |
| 5 Duplicates (hash) / near-duplicates / revisions, never silent deletion | Tested | exact: SHA-256 on the device → warning, both kept (e2e-docmgmt step 2); in bulk import checked **before** saving and skipped or kept as chosen. Revisions: "possibly a revision (98 % similar)" in Related → *Link as version* (step 6) |
| 6 Version history: view, restore | Tested | versions are linked documents; *Versions* lists them, *Make current* changes only which one is shown (step 7). **Compare with the previous version** (one tap in *Versions*): sentences added / removed, worked out on the device from the stored text, nothing sent (e2e-docmgmt step 8, Chromium + WebKit). Needs the text of both versions (text layer, Word, or OCR); very long documents are compared up to 1 500 sentences each and say so. It is a sentence comparison, not a legal redline |
| 7 Related documents with explanations | Tested | references ("refers to 123/25"), referred-by, shared tags, similar content %, same folder (step 6) |
| 8 Recently viewed | Tested | *Recent* filter: documents actually opened, newest first, with the time opened; imported-but-never-opened documents are not listed (e2e-docmgmt step 9) |
| 9 Timelines (document / added / revision dates distinguished) | Tested | *Timeline* filter: month headings; each entry says which date it is ordered by — the document's own date, the date added, or the date revised (step 9) |
| 10 Recycle bin, safe permanent deletion | Tested | delete → bin on every synced device; restore; permanent delete asks again (step 3). Items are **not** removed automatically after 30 days (shown as "kept 30 days"; removal stays a manual, confirmed step) — automatic expiry deliberately not implemented to avoid silent deletion |
| 11 Bulk upload (progress, duplicates, resume, errors, hundreds–thousands) | Tested | *Import many documents*: several files or a whole folder (folder picker where the browser has one — not iPad/iPhone Safari). Saved one by one (an interruption loses at most one file), identical files skipped by hash before saving (or kept, if ticked), errors listed with reasons, pause / cancel, choosing the same files again continues. `tests/e2e-bulk.cjs` 9/9 on Chromium tablet and WebKit iPad: 300 synthetic files 290 saved / 6 identical / 4 errors in 3.5 s (Chromium) and 17.7 s (WebKit); re-choosing recognises all 296 in < 3 s; cancel + continue; pause; device-full stops the import (unit test) |
| Library size | Tested | 2 000 documents: list drawn in 62–68 ms (Chromium) / 185–211 ms (WebKit), name search 29–37 / 63–105 ms, decrypting the whole list 0.8 / 1.1 s (emulated, this container's CPU) |
| 12 Selective offline (*Keep on this device* / *Free up space*) | Tested (emulated devices) | Needs sync on. *In the cloud* filter → *Keep all on this device*, or per document. *Free up space* removes only this device's copy, and only after the server confirms every encrypted piece and the first and last piece of each file download and pass their integrity check; refused offline or when the files here differ from the synced ones; details, notes and stored text stay; other devices unaffected; opens offline once kept (e2e-sync step 5b). Browsers may still evict site storage under pressure — the app asks for persistent storage but cannot guarantee it |
| 13 Statuses | Tested | six statuses, label + filter rule (step 4) |
| 14 Confidentiality classifications with separate processing permissions | Tested | normal / internal / confidential (asks before any AI request carrying the document, naming it; remembered 15 min) / restricted (never sent). One check in `ai.js` covers ask, compare, chat, handwriting, overview, search-rank; **every** document a request carries is checked (both sides of Compare, and any library documents attached), the dialog names each one, one restricted document blocks the whole request (e2e-docmgmt step 13); general-scope questions unaffected (steps 8–10, mock AI). The label is **not** security by itself — the app says so in Details. Known gap: Compare checks the open document only |
| 15 Khmer OCR | Tested (synthetic scans, emulated devices) | approved by the owner: Tesseract.js 7 (Khmer + English, LSTM `best_int`) runs **in the browser**, files served from this site only (`tools/vendor-tesseract.md`), off by default (Settings), ~8 MB downloaded once per device. Printed Khmer, English, mixed, Khmer numerals, multi-page scanned PDFs, sideways / upside-down photos (turned automatically), letter layout, table pages (borders removed on a copy before reading). Original never changed. Each page's confidence kept; < 70 % flagged *uncertain* (listed in Details), < 45 % *unreadable* and the text **discarded** (no invented text). Character accuracy on synthetic pages: clean 99.6 %, degraded photo 98.9 %, sideways 99.6 %, upside down 99.8 %, table 94.4 %, 2-page scanned PDF 97.2–98.0 %. Not measured: real photos of real letters, handwriting (not supported), low-end phones. The AI page-reading path (existing, Claude) follows item 14 |
| 16 Batch OCR / indexing queue | Tested | the text of every document without one is read **on the device** (PDF text layer, Word / ODT / RTF / DOC / TXT; with OCR on, also scanned pages and photos) while the library screen is showing; pauses when a document is opened or the app locks; progress per page; stopping part-way stores nothing for that document; failed documents retried next session; *Details → Read the text again* to retry one; OCR engine unloaded when the queue is done. 380 documents in 8 s / 24 s without OCR; OCR ≈ 1–2 s per clean page, ≈ 4–6 s for a sideways page (this container's CPU). Library search now also searches inside the stored text ("found in the text"). `tests/e2e-ocr.cjs` 10/10 Chromium tablet + WebKit iPad. No cost: nothing is sent; up to 150 OCR pages per document (more are counted, not read). Confidentiality: on-device OCR is allowed for every classification because nothing leaves the device |

(Later versions get their own tables when they start.)
