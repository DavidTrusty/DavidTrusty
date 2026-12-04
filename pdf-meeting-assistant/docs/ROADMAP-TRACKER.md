# ChandyDocument master roadmap tracker (v2.0 → v3.0)

Status words: **Planned** · **In development** · **Implemented** (code exists) · **Tested** (automated, emulated) ·
**Passed** (all its tests pass in a full regression) · **Needs device test** (physical hardware) · **Blocked**
(external dependency) · **Needs approval**. "Simulated" is always written where an AI or service is mocked.

| Version | Theme | Status |
|---|---|---|
| v2.0 | Calendar, reminders, schedule reading | Passed (emulated, simulated AI) · Needs device test · Needs approval to deploy · real-API model comparison Blocked (no key) |
| v2.1 | Secure cross-device sync | Tested (local, synthetic data) — physical-device tests and deployment **Require approval / devices** |
| v2.2 | Intelligent document management, Khmer OCR | Tested (targeted runs; emulated devices, synthetic documents) — the full regression for this version is **deferred** to the next checkpoint (see "Deferred tests") · Needs device test (OCR speed, offline open on iPad) |
| v2.3 | AI Knowledge Centre (whole-library questions, retrieval, citations) | Tested (targeted; **simulated AI**) · answer quality with the real API **Blocked** (no key) · voice questions **Needs approval** |
| v2.4 | Project workspaces, multi-document reading, PDF tools | Projects, tasks, advanced search, multi-document reading Tested (targeted; emulated) · PDF tools **Require approval** (PDF-writing library) |
| v2.5 | Personal AI secretary (briefings, tasks, follow-ups) | Core Tested (targeted; emulated; **simulated AI**) — task reminders, holidays, third-party calendar links open (see table) |
| v2.6 | Official document writing and editing | Core Tested (targeted; emulated; **simulated AI**): drafts, templates, AI draft, wording check, tracked changes, translation, consistency, Word export, redaction · Word *editing in place* and PowerPoint **not built** (see table) |
| v2.7 | Meeting intelligence (recording, transcription, minutes) | Minutes from a typed/pasted record Tested (**simulated AI**) · audio recording Tested (Chromium, fake microphone; **off by default**, needs approval to switch on) · speech-to-text, speakers, live translation **Require approval** (third-party speech service) |
| v2.8 | Integrations and device expansion | **Requires approval** — every item sends data to a third party or needs accounts / app-store work (see table). Not started |
| v2.9 | Full quality and security review | Done in the development environment: review fixes (OCR pause line, recording length, runner), working-day simulation across two emulated devices (`e2e-workday`), full regression at the checkpoint — see `docs/TESTING-REPORT.md`. External audit: not done |
| v3.0 | Integrated release | **Release candidate 3.0.0 prepared — not deployed** (needs the owner's approval). Package, feature completion report, testing report, security architecture, cost report, Khmer user guide, deployment and rollback plan in `docs/` |

## v2.1 — secure sync

| Feature | Status | Notes |
|---|---|---|
| Hosting capability check (PHP, SQLite, limits, disk) | Tested (v3.1: SQLite write/read + WAL, app file count, ready-for-sync; `e2e-hostcheck` 5/5, local server) | real figures from the host: **Blocked** (no cPanel access; owner, STAGING-PLAN §3.5) |
| Server sync API (devices, records, pieces, versions, bin, quota) | Tested | `tests/sync-api.mjs`: 47/47 (local PHP 8.2 lane, synthetic data, two simulated devices); off by default → 403 `sync_off` |
| Client encryption (Library Key, item keys, recovery code) | Tested | WebCrypto only; `tests/unit/sync.test.mjs` 8/8; server files checked to hold no plaintext |
| Device pairing (ECDH + comparison code) | Tested | e2e-sync step 7 (two browser contexts); guessing limited to 10 wrong codes / 10 min |
| Sync engine (incremental, offline queue, retry, resume) | Tested | `tests/sync-engine.mjs` 28/28; changes are retried on the next run (every 3 min, on save, on reconnect) |
| Three-way merge and conflict list | Tested | conflict screen in Settings: e2e-sync step 6b (the replaced text is shown so it can be copied back) |
| Migration of existing local libraries (preview, backup first, no deletion) | Tested | synthetic data only; read-back check after the first upload; real libraries: **Needs approval** |
| Selective offline (cloud-only documents downloaded on open) | Tested | e2e-sync step 5 (101-page PDF) |
| Device list and revocation | Tested | Removing a device cuts its server access at once (sync-api, e2e-sync step 8); the app then offers a key change |
| Sync status indicator | Tested (v3.1) | header chip + Settings line; offline / error (names its code) / syncing; `e2e-syncchip` 7/7 |
| Unlock with fingerprint / face (WebAuthn PRF) | Tested — **Requires physical-device testing** | Off by default, per device. `tests/e2e-bio.cjs` 7/7 with Chromium's *virtual* authenticator (turn on, unlock, not-verified refused, switched off after a password change, stale password dropped). Real Touch ID / Face ID / Android fingerprint / Windows Hello: not tested. Devices without the PRF extension say so and stay on the password |
| Changing the sync key (key rotation) | Tested | Settings → Change the sync key (also offered after removing a device). `tests/sync-engine.mjs` section 8b (14 checks incl. both kinds of interruption), `tests/sync-api.mjs` 8b (3 refusals), e2e-sync step 8b through the real screens. Synthetic data only |
| Two-step sign-in (authenticator app codes, RFC 6238) | Tested | Off until turned on in Settings. `tests/totp-test.php` 20/20 RFC vectors; `tests/e2e-totp.cjs` 8/8 (turn on, sign in, wrong / reused code refused, backup code once, code guessing locked out like passwords — also when alternated with the right password in Settings — turn off). Protects the **server** sign-in only, not offline unlocking of a device that already holds its documents. A real authenticator app on a phone: **Needs device test** |
| Deployment of sync to chandyhack.com | Needs approval | also needs the authorisation decision |

Readiness audit (what is and is not done, and what later versions depend on): docs/V2.1-SYNC-READINESS.md.

## v2.2 — intelligent document management and Khmer OCR

Design: docs/V2.2-DESIGN.md. No storage migration (new optional fields in the encrypted document details; the
extracted text is a new encrypted `text:<id>` entry, kept on the device only). Synthetic documents only.

| Spec item | Status | Notes |
|---|---|---|
| 1 Smart folders (nested, favourites) | Tested | `A/B/C` paths ≤ 4 levels, chips with › parent and ↳ sub-folders; `docmeta.test.mjs`. v3.1: folder **suggestions** from where similar documents are filed (device-only), `e2e-work`; project associations via Work |
| 2 Automatic naming, original name kept, confirm before renaming | Tested | Suggestions dialog: rename is **unticked** by default; `origName` stored on save and never overwritten. e2e-docmgmt step 5 |
| 3 Categorisation (13 official forms + other) | Tested | on-device Khmer/English keyword table (`docintel.js`), shown with the matched words; e2e step 5 (synthetic invitation) |
| 4 Suggested and custom tags | Tested | suggestions add, never remove manual tags; ≤ 30 tags, de-duplicated (e2e step 4) |
| 5 Duplicates (hash) / near-duplicates / revisions, never silent deletion | Tested | exact: SHA-256 on the device → warning, both kept (e2e-docmgmt step 2); in bulk import checked **before** saving and skipped or kept as chosen. Revisions: "possibly a revision (98 % similar)" in Related → *Link as version* (step 6) |
| 6 Version history: view, restore | Tested | versions are linked documents; *Versions* lists them, *Make current* changes only which one is shown (step 7). **Compare with the previous version** (one tap in *Versions*): sentences added / removed, worked out on the device from the stored text, nothing sent (e2e-docmgmt step 8, Chromium + WebKit). Needs the text of both versions (text layer, Word, or OCR); very long documents are compared up to 1 500 sentences each and say so. It is a sentence comparison, not a legal redline |
| 7 Related documents with explanations | Tested | references ("refers to 123/25"), referred-by, shared tags, similar content %, same folder (step 6) |
| 8 Recently viewed | Tested | *Recent* filter: documents actually opened, newest first, with the time opened; imported-but-never-opened documents are not listed (e2e-docmgmt step 9) |
| 9 Timelines (document / added / revision dates distinguished) | Tested | *Timeline* filter: month headings; each entry says which date it is ordered by — the document's own date, the date added, or the date revised (step 9) |
| 10 Recycle bin, safe permanent deletion | Tested | delete → bin on every synced device; restore; permanent delete asks again (step 3). Since v3.2 an optional auto-empty after 30/90 days exists (off by default; only items covered by a newer checked backup — `e2e-autobackup`). Before v3.2 items were **not** removed automatically (shown as "kept 30 days"; removal stays a manual, confirmed step) — automatic expiry deliberately not implemented to avoid silent deletion |
| 11 Bulk upload (progress, duplicates, resume, errors, hundreds–thousands) | Tested | *Import many documents*: several files or a whole folder (folder picker where the browser has one — not iPad/iPhone Safari). Saved one by one (an interruption loses at most one file), identical files skipped by hash before saving (or kept, if ticked), errors listed with reasons, pause / cancel, choosing the same files again continues. `tests/e2e-bulk.cjs` 9/9 on Chromium tablet and WebKit iPad: 300 synthetic files 290 saved / 6 identical / 4 errors in 3.5 s (Chromium) and 17.7 s (WebKit); re-choosing recognises all 296 in < 3 s; cancel + continue; pause; device-full stops the import (unit test) |
| Library size | Tested | 2 000 documents: list drawn in 62–68 ms (Chromium) / 185–211 ms (WebKit), name search 29–37 / 63–105 ms, decrypting the whole list 0.8 / 1.1 s (emulated, this container's CPU) |
| 12 Selective offline (*Keep on this device* / *Free up space*) | Tested (emulated devices) | Needs sync on. *In the cloud* filter → *Keep all on this device*, or per document. *Free up space* removes only this device's copy, and only after the server confirms every encrypted piece and the first and last piece of each file download and pass their integrity check; refused offline or when the files here differ from the synced ones; details, notes and stored text stay; other devices unaffected; opens offline once kept (e2e-sync step 5b). Browsers may still evict site storage under pressure — the app asks for persistent storage but cannot guarantee it |
| 13 Statuses | Tested | six statuses, label + filter rule (step 4) |
| 14 Confidentiality classifications with separate processing permissions | Tested | normal / internal / confidential (asks before any AI request carrying the document, naming it; remembered 15 min) / restricted (never sent). One check in `ai.js` covers ask, compare, chat, handwriting, overview, search-rank; **every** document a request carries is checked (both sides of Compare, and any library documents attached), the dialog names each one, one restricted document blocks the whole request (e2e-docmgmt step 13); general-scope questions unaffected (steps 8–10, mock AI). The label is **not** security by itself — the app says so in Details. Known gap: Compare checks the open document only |
| 15 Khmer OCR | Tested (synthetic scans, emulated devices) | approved by the owner: Tesseract.js 7 (Khmer + English, LSTM `best_int`) runs **in the browser**, files served from this site only (`tools/vendor-tesseract.md`), off by default (Settings), ~8 MB downloaded once per device. Printed Khmer, English, mixed, Khmer numerals, multi-page scanned PDFs, sideways / upside-down photos (turned automatically), letter layout, table pages (borders removed on a copy before reading). Original never changed. Each page's confidence kept; < 70 % flagged *uncertain* (listed in Details), < 45 % *unreadable* and the text **discarded** (no invented text). Character accuracy on synthetic pages: clean 99.6 %, degraded photo 98.9 %, sideways 99.6 %, upside down 99.8 %, table 94.4 %, 2-page scanned PDF 97.2–98.0 %. Not measured: real photos of real letters, handwriting (not supported), low-end phones. The AI page-reading path (existing, Claude) follows item 14 |
| 16 Batch OCR / indexing queue | Tested | the text of every document without one is read **on the device** (PDF text layer, Word / ODT / RTF / DOC / TXT; with OCR on, also scanned pages and photos) while the library screen is showing; pauses when a document is opened or the app locks; progress per page; stopping part-way stores nothing for that document; failed documents retried next session; *Details → Read the text again* to retry one; OCR engine unloaded when the queue is done. 380 documents in 8 s / 24 s without OCR; OCR ≈ 1–2 s per clean page, ≈ 4–6 s for a sideways page (this container's CPU). Library search now also searches inside the stored text ("found in the text"). `tests/e2e-ocr.cjs` 10/10 Chromium tablet + WebKit iPad. No cost: nothing is sent; up to 150 OCR pages per document (more are counted, not read). Confidentiality: on-device OCR is allowed for every classification because nothing leaves the device |

## v2.3 — AI Knowledge Centre

Design and limits: docs/V2.3-DESIGN.md. No stored index: the encrypted text kept per document (v2.2) is searched in
memory on the device. AI answers below are from the **mock** AI.

| Spec item | Status | Notes |
|---|---|---|
| Ask across the whole authorised library | Tested (simulated AI) | `e2e-knowledge` 15/15 Chromium tablet and WebKit iPad; only passages chosen on the device are sent (≤ 16, ≤ 26 000 characters, checked by the server) |
| Khmer search without word spaces; hybrid search | Tested | whole terms + 3-character pieces on compact text (BM25), plus optional wider terms from the **question only**; `klib.test.mjs` 9/9. Not embedding-based (design doc explains) |
| Retrieval from hundreds or thousands of documents | Tested (Node, synthetic) | 2 000 letters searched in ≈ 30 ms after ≈ 40 ms preparation; in-browser figure at that size **not measured** (deferred) |
| Related-document discovery; relationship map | Tested | map from reference numbers, tags, similar content (step in `e2e-knowledge`) |
| Cross-document analysis; contradiction detection; historical research | Tested (simulated AI) | modes analyse / contradict / history; history sends sources oldest first. Real-API quality **not measured** |
| Accurate, clickable source references | Tested | every quote checked on the device against the passage; invented quote marked, citation of an unsent source dropped; a source opens its document at the page |
| "Not found" instead of invention | Tested (simulated AI) | `answered:false` path shown as not found |
| Efficient request costs | Tested | one request per question (plus one small question-only request when wider terms are on); answers cached per question and sources; width setting short / standard / wide |
| Confidentiality | Tested | restricted never sent and reported; confidential named and confirmed; decrypted texts dropped on lock; nothing in logs (`security` 68/68) |
| OCR text feeds the Knowledge Centre | Tested | same text record; sources read by OCR are marked, pages the OCR was unsure about are flagged |
| Summaries, key points | Tested (simulated AI) | mode summary; key points come as the cited points of every answer |
| Saved preferences (not retraining) | Tested | step 15 of `e2e-knowledge`; plain text, deletable |
| Read aloud | Implemented (partly) | only with an on-device Khmer voice; none exists in the test browsers, so **not exercised** — **Needs device test** |
| Questions by voice | Needs approval | browser speech recognition sends audio to the browser vendor |

## v2.4 — project workspaces and advanced workflows

| Spec item | Status | Notes |
|---|---|---|
| Project workspaces (documents, meetings, notes, decisions, outstanding issues) | Tested | `e2e-work` 16/16 Chromium tablet; documents are linked, never moved or deleted |
| Dashboard, status, milestones, tasks, deadlines, timeline | Tested | `workcore.test.mjs` 8/8; timeline labels each date (document date / date saved / meeting / milestone / task / decision) |
| Project-specific AI questions and summaries | Tested (simulated AI) | Knowledge Centre limited to the project's documents; request checked to carry no other document |
| Project-specific confidentiality | Tested | project rule normal / ask / never; stricter of project and document applies in the one AI check |
| Project document relationships | Tested (v3.1) | *Possibly related documents* (device-only), `e2e-work` |
| AI conversations per project | Tested (v3.1, **simulated AI**) | questions saved with their project; listed inside the project and grouped by project elsewhere; `e2e-work` |
| Advanced search (13 fields combined) | Tested | on the device; institution / person are text matches, not a register; annotations = typed notes, answers, conversations saved with the document (pen strokes are not searchable) |
| Sync of projects and tasks | Tested (v3.1) | two-device test `e2e-syncwork` 4/4 (projects, tasks, drafts, names register, holidays; concurrent edits merged) |
| Multi-document reading (tabs, side by side) | Tested (emulated) | `e2e-multidoc` 10/10 on Chromium tablet, WebKit iPad and iPhone 15. Tabs for documents opened in this session; a second saved document opens **read-only** beside the first (own page / zoom, resizable divider, remembered width; stacked on a narrow screen); pen and AI tools act on the first document only; *Ask AI about both* limits the Knowledge Centre to the two. Not done: more than two side by side, split view of one document, synchronised scrolling |
| PDF tools (merge, split, rotate, …, marks, visual signature) | **Requires approval** | writing PDF files needs a PDF-writing library (pdf-lib, MIT, ~0.5 MB, would be self-hosted like PDF.js). An external dependency → the owner decides. Not started |

## v2.5 — personal AI secretary

| Spec item | Status | Notes |
|---|---|---|
| 1 Morning briefing | Tested (emulated) | Work → *Today*: today's meetings, overdue, deadlines of the next 7 days, documents needing attention, follow-ups, coming meetings, documents for today. Built on the device from saved items — **no AI request** (`briefcore.test.mjs`, `e2e-secretary` 14/14 Chromium tablet, WebKit iPad, iPhone 15) |
| 2 Meeting preparation | Tested (simulated AI) | *Prepare* button on today's meetings and in the calendar's event details: invitation, agenda, project documents, earlier meetings (same reference number / similar title / same project), decisions, open issues, tasks. The AI briefing is a separate explicit step, limited to those documents, with sources; documents under a *never* rule are left out |
| 3 Evening briefing | Tested | completed today, meetings held, still open, tomorrow |
| 4 Task manager | Tested (v2.4) | subtasks, priority, due date/time, repeat, project, documents, meeting link |
| 5 AI task extraction | Tested (**simulated AI**) | library menu → *Suggest tasks (AI)*: one request (`api/tasks.php`), each suggestion shows the words it rests on; a quote not found in the text is flagged and left unticked; nothing is added without confirmation; duplicates are marked. Quality with the real model **Blocked** (no API key here). Meeting records as a source: Planned (v2.7) |
| 6 Outstanding work tracker | Tested | overdue / open lists in *Today* and *Tasks* |
| 7 Priority inbox | Tested | every row states its reason (follow-up due, task due, awaiting reply, under review, new and unopened, invitation of a meeting) |
| 8 Follow-up tracker | Tested | library menu → *Follow up / awaiting reply* makes a follow-up task linked to the document |
| 9 Reminders for tasks | Tested (v3.1) | reminder on the task itself (0 min – 1 week before the due time) through the calendar's alert; `e2e-transcript`, `workcore.test` |
| 10 Weekly summary | Tested | completed tasks, meetings held, cancelled, outstanding, next 7 days — device-only |
| 11 Smart suggestions | Tested | documents for today, related documents in a project, folder suggestions; no notifications are sent for suggestions (by design) |
| Calendar: Google / Outlook integration, Telegram reminders | **Requires approval** | third-party services and accounts; confidential meeting details would leave the device. Not started. Apple/any calendar: `.ics` export exists (v2.0) |
| Calendar: Cambodian public holidays | Tested (v3.1) | owner's official list pasted or .ics imported; never computed; warning for meetings on a holiday; `e2e-calplus` 9/9. The list itself: **Needs approval** (owner supplies) |
| Calendar: conflicts, cancellation / reschedule detection, history, recurring events, cross-device sync | Tested earlier (v2.0 / v2.1) | unchanged |
| Calendar: location navigation, travel reminders, meeting outcomes | Tested (v3.1) | travel time → leave-by + reminder; outcome; maps only on a tap after a notice, address only; `e2e-calplus` |

## v2.6 — official document writing and editing

| Spec item | Status | Notes |
|---|---|---|
| 1 Word (DOCX) editing | **Not built as specified** | What exists: *Edit a copy* takes a document's **text** into a draft (original file untouched) and exports a new, simply formatted .docx. Editing an existing Word file in place while keeping its tables, images, headers and numbering needs a Word-editing component (third-party library, large) → owner's decision. Not claimed as Word compatibility |
| 2 AI official letter drafting | Tested (**simulated AI**) | Work → *Writing* → *AI first draft*: instructions + stated facts + optional template; facts not given become `[សូមបំពេញ៖ …]`; the draft is labelled as AI wording until marked checked. Quality of real Khmer drafting **Blocked** (no API key here) |
| 3 Template library | Tested | templates (text + format) pasted or copied from a library document; kinds: letter, memo, report, minutes, proposal, briefing, presentation |
| 4 Formatting rules | Tested (export) | per template / draft: font, size, line spacing, margins, alignment, centred top lines, first-line indent. Headers/footers, numbering, logos: Planned. Nothing "official" is assumed — the rules are whatever the owner sets |
| 5 Khmer spelling and grammar | Tested (**simulated AI**) | suggestions quote the exact words; only wording found in the text can be applied; names, dates, numbers are not corrected (listed as "check yourself") |
| 6 Formal language refinement | Tested (**simulated AI**) | accept / reject each suggestion; nothing changes until *Apply* |
| 7 Track changes | Tested | changes against the starting text (added / removed marked), up to 12 earlier versions, restore. Side-by-side: translation panel only. Word-native tracked changes in the exported file: Planned |
| 8 Cross-document consistency | Tested (**simulated AI**) | draft vs one library document; both quotes verified; the app does not say which is right |
| 9 Reference checking | Tested (v3.1) | names-and-titles register (encrypted, synced), on-device check: known wrong spellings, near misses, wrong titles; fixed only on «Use»; `writecore.test`, `e2e-write` |
| 10 Approval status | Tested | draft / under review / approved / final, with the notice that it is this app's label, not an official approval |
| 11 Word and PDF export | Tested (Word, text, print → PDF in Chromium) | .docx validated and read back; v3.1 header/footer/page numbers/logo checked with python-docx and a LibreOffice render; print → A4 PDF with margin header/footer checked (`e2e-write`). **Not verified in Microsoft Word itself**; Safari prints without margin headers |
| 12 AI PowerPoint | **Requires approval** / Planned | needs a presentation-file writer (library) and approved templates |
| 13 Translation | Tested (**simulated AI**) | Khmer / English / French / Chinese; original kept beside it; uncertain terms listed; translation can be kept as a new draft |
| 14 Secure redaction | Tested (emulated) | library menu → *Redacted copy for sharing* (PDF, scan, photo): a new picture-only PDF; tests confirm no text, fonts, annotations or properties in the file, black pixels where marked, original byte-identical, and that the app's own check rejects a file that still has text. Result is not searchable; pen marks are not included; Word/text files are refused with an explanation |

## v2.7 — meeting intelligence

| Spec item | Status | Notes |
|---|---|---|
| 1 Audio recording | Tested (Chromium, fake microphone) · **Requires approval to switch on** | off by default (`allow_recording` in the config; the site otherwise sends `Permissions-Policy: microphone=()`). Starts only after a confirmation; red indicator with time on every screen; pause / resume / stop / delete; stored encrypted on the device in pieces; never uploaded or synced; retention 7 / 30 / 90 days or until deleted; Lock stops and saves first. While recording the app does not auto-lock (stated in the confirmation) — a decision for the owner to review. **Not tested on WebKit / a real iPad or phone** (no fake microphone there); iOS may stop a recording when the app is in the background |
| 2 Khmer speech transcription | **Requires approval** | needs a speech-recognition service or model; the AI model used by this app does not accept audio. Sending meeting audio to a third party is the owner's decision. Not started |
| 3 Speaker separation | **Requires approval** | depends on item 2 |
| 4 AI meeting minutes | Tested (**simulated AI**) | Writing → *Minutes from a meeting record* (typed notes or a pasted transcript): topics, decisions, proposals, responsibilities, open questions; becomes an editable draft headed "prepared by AI — not approved" |
| 5 Decision extraction | Tested (**simulated AI**) | decisions and proposals are separate lists; every item shows its source words; an unverifiable item is unticked |
| 6 Responsibility extraction | Tested (**simulated AI**) | reviewed before use; optional: add the ticked ones to Tasks |
| 7 Deadline extraction | Tested (v3.1, **simulated AI**) | due dates on tasks; ticked responsibilities with a date → calendar deadlines with source words, "date uncertain"; `e2e-write` |
| 8 Transcript search · 9 Audio timestamps | Tested (v3.1) | library search covers drafts, minutes + meeting records, recording-mark notes; marks while recording, play from a mark; `e2e-transcript` 7/7 |
| 10 Live translation | **Requires approval** | must not touch live.chandyhack.com; separate design |
| 11 Meeting report generation | Tested (as item 4) | uses the draft editor and templates |

## v2.8 — external integrations and device expansion

Nothing in this phase has been started: each item needs the owner's approval because it sends documents or meeting
details to another company's service, needs accounts and keys to be created, or (apps) needs a paid developer
account and store review.

| Item | Status | What approval is needed for |
|---|---|---|
| Google Drive import | Tested with stand-ins (v3.1; optional, off unless keys are configured) | `e2e-gdrive` 6/6: drive.file scope, Google Doc → Word, token revoked, cancel, failure. Real Google sign-in: **Needs approval** (Google Cloud project) |
| OneDrive, Dropbox | **Requires approval** | app registration with Microsoft / Dropbox; documents pass through their picker |
| Telegram (reminders, sending) | **Requires approval** | a bot token; reminder text would be readable by Telegram |
| Gmail / Outlook integration | **Requires approval** | OAuth app verification; mail content leaves the device |
| Google / Outlook calendar | **Requires approval** | as above; `.ics` export already works with any calendar |
| Windows desktop companion | Tested (v3.1, emulated) | installed web app: file handlers ("Open with"), shortcuts, focus-existing launch; `e2e-launch` 7/7. **Needs device test** on a real PC; a native program would need code signing |
| Android share target | Tested (emulated) | manifest share target + service worker (`e2e-schedule` step 15); **Needs device test** on Android |
| iPhone / iPad integration, native notifications | **Requires approval** | background notifications on iOS need a native app or web push with a push service |

## Deferred tests

Recorded so nothing is forgotten. A targeted run lists what it did not select in `<out>/summary.json`.

**Cleared at the v3.0 checkpoint.** The full regression (`node tests/run.mjs --full` on 6d54452, 77 suites + unit)
ran every suite previously on this list; the 3 failures were fixed and re-run (docs/TESTING-REPORT.md, v3.0
section). The 28-profile sweep, all preview tests and the release-ZIP smoke test were run for v3.0 as well.
Suites changed after 6d54452 were re-run individually or by `--changed=6d54452` (20/20).

**Tests still to write**

| Test | For |
|---|---|
| ~~Two browsers: a project and a task made on one device appear on the other; both edit → merged~~ — **written**: `e2e-workday` (project, tasks, drafts across tablet + phone; task done on one, draft edited on the other, merged both ways) | v2.4 / v2.6 sync of `work` and `write` |
| ~~Browser test of *Possibly related documents*~~ — **written** (v3.1, `e2e-work`); linking a calendar meeting to a project: still to write | v2.4 |
| In-browser search time with 2 000 documents in the Knowledge Centre (`kperf.cjs` exists, not run) | v2.3 |
| Upgrade matrix entry: a v2.1 library opened by this build shows projects empty and loses nothing | v2.4 (the matrix passed 31/31 with v2.3; `work` is a new entry only) |
| Real API: answer quality, citation accuracy, cost per question | v2.3 — Blocked (no key) |
| Physical devices: iPad offline open, OCR speed, reminders, fingerprint | all — Needs device |

(Later versions get their own tables when they start.)
