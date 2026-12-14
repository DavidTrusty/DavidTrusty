# Changelog

## v4.0.2 — Chandy AI from any app: menu, Share, or the new "Chandy AI" screen tile (Android app only; website unchanged)

Owner request (14 December 2026): make Ask Chandy AI work across as many Android apps as possible, without
Gmail-specific tricks, without misleading filters, and without Accessibility or overlay permissions. Details,
compatibility matrix and evidence: `docs/V4.0.2-UNIVERSAL-COMPATIBILITY.md`.

- **Three ways in, one assistant:**
  1. **Select text → Ask Chandy AI** in the selection menu, in apps whose package visibility allows it (unchanged
     from v4.0.1).
  2. **Share → Chandy AI** for text, links and pictures, from any app with a Share button. Links now arrive with
     their page title (`EXTRA_SUBJECT`) plus the address. The page itself is not fetched.
  3. **New "Chandy AI" Quick Settings tile**, for apps where the menu cannot show it (PDF viewers, Telegram,
     WhatsApp, apps that draw their own text, pictures of text). Tap the tile → Android's own consent screen →
     one picture of the screen → it opens in the assistant → crop → Khmer/English OCR → ask.
- The capture uses Android's MediaProjection with consent every time. It takes **one frame and stops**: no recording,
  no background capture, no clipboard reading. Protected windows (FLAG_SECURE: banking, passwords) stay black, as
  Android requires. The picture stays in the app's memory for at most 15 minutes and is sent only if a question is
  asked.
- The assistant now opens in its own task, so closing it always returns to the app being read. Verified: from
  Share it sits on top of the host app's task.
- Android 13+ offers once to add the tile (`requestAddTileService`). Otherwise it can be added from the
  quick-panel editor.
- New permissions: `FOREGROUND_SERVICE` and `FOREGROUND_SERVICE_MEDIA_PROJECTION` (both install-time, no prompt).
  Still none of: overlay, Accessibility, QUERY_ALL_PACKAGES, clipboard.
- Investigated and **not** added:
  - A floating bubble: it needs the "display over other apps" permission or a conversation notification, and is
    not justified for one user.
  - Extra filters to "become visible" (such as registering as a browser): rejected as misleading.
- Tests (emulators Android 13, 14, 15, 16; no physical phone):
  - New `android/tools/emulator-compat.sh`, which checks resolution, filters, permissions, upgrade, and the real
    selection menu inside five typical host-app visibility patterns.
  - Real Google apps from the Android 16 Play image installed and checked for visibility.
  - `check-apk-visibility.sh` extended with the tile, capture, Share and forbidden-permission guards.
  - `ProtocolTest` 11/11.
- Same app ID and release key; versionCode 40002; installs over 4.0.0/4.0.1 with data kept.

## v4.0.1 — "Ask Chandy AI" now appears in Gmail's selection menu (Android app only; website unchanged)

Owner report from a physical Samsung (14 December 2026): in Gmail, ⋮ showed "Ask Claude" but not "Ask Chandy AI",
not even under Manage apps. Details and evidence: `docs/V4.0.1-TEXT-SELECTION-FIX.md`.

- **Root cause:** Android package visibility. The selection menu is built inside Gmail, and Gmail's `<queries>` do
  not include PROCESS_TEXT, so Gmail could not see ChandyDocument at all. The v4.0.0 manifest itself was correct.
- **Fix:** MainActivity also handles **VIEW** for PDF and Word files ("Open in ChandyDocument"). That matches Gmail's
  "apps that open files" query, so the whole app becomes visible and Ask Chandy AI is listed. Only `content://` files
  are accepted, through the same size-limited path as Share.
- Verified on Android 16 (emulator) with Gmail's real APK and a probe that copies Gmail's queries:
  - before: 0 results, menu Copy/Share/Select all;
  - after: menu Copy/Share/Select all/**Ask Chandy AI**.
  - Not yet confirmed on the Samsung phone.
- Same app ID and release key; versionCode 40001; installs over v4.0.0.
- New `android/tools/check-apk-visibility.sh` (release-APK guard) and `android/tools/visibility-probe/` (test app).
- No website, backend, permission or security-model change. No Accessibility or overlay permission.

## v4.0.0 — Chandy AI Anywhere and the Android app (not deployed; update prompt in docs/PRODUCTION-V4.0-UPDATE-HANDOVER.md)

Owner request (13 December 2026): highlight a paragraph in any Android app → "Ask Chandy AI" → a small floating
assistant answers in Khmer → close and keep reading. Details: `docs/V4.0-CHANDY-AI-ANYWHERE.md`.

- **Android app** (`android/`, `dist/archive/ChandyDocument-v4.0.0.apk`):
  - The chandyhack.com website in an app window, with one login shared with the assistant.
  - Samsung phones, foldables, tablets, split screen and DeX.
  - Share → Open in ChandyDocument for PDF and Word.
  - Fixed app ID `com.chandyhack.chandydocument`; one release key, kept out of git.
- **"សួរ Chandy AI" / "Ask Chandy AI"** in other apps' text-selection menu (PROCESS_TEXT), plus Share → Chandy AI
  for text and pictures. The window is a translucent rounded card: no overlay, accessibility or screen-capture
  permission.
- **Compact assistant page** `?assistant=1` (`assistant.js`):
  - Selected-text card (expand, edit, add a picture → crop → on-device Khmer OCR → review).
  - Modes "selected text only" (default) and "also search my library" (on-device search; up to 4 excerpts;
    "never send" documents excluded).
  - 9 quick actions, any typed or spoken question, streamed answers and follow-ups.
  - Read aloud (device voice, pause, speed), copy, share.
  - Save only on request: library document in a chosen folder or project, notes, .txt export or copy.
  - Text size A−/A+, expand, minimise, close.
  - Web fallback `#t=<text>` for iPhone Shortcuts.
- **AI:**
  - New actions translate, detail, legal, improve and terms.
  - Highlighted text is framed as an excerpt (`<selected_text>`), kept apart from `<library_passages>`, and
    neutralised against block escapes.
  - The AI never claims to have read the whole document.
- `nativebridge.js`: device speech, share and file saving inside the app; the website is unchanged in browsers.
- No new database, service, subscription or login. Same encryption model. Includes v3.5.1.
- Tests:
  - New `tests/e2e-assistant.cjs` (13 steps; Android bridge simulated) and `android/…/ProtocolTest.kt` (9 JVM
    unit tests).
  - `tests/mock-anthropic.mjs` now answers `<selected_text>` requests like `<passages>` ones.

## v3.5.1 — one login, one password entry (not deployed; update prompt in docs/PRODUCTION-V3.5.1-UPDATE-HANDOVER.md)

Owner request (8 December 2026): open the site, type the password once, everything is there — like Dneth Apartment.

- **Why the password was asked repeatedly:** the live `config.php` (written by an older version) has no
  `'stay_signed_in'` line, and a missing line meant off: 10-minute screen lock, 30-minute idle session, nothing
  remembered after closing the browser, and the device key removed at every lock. Also a second "Open your library"
  prompt could follow sign-in, and the password field flashed while a signed-in device reopened.
- **Stay signed in on by default** (`'stay_signed_in' => false` turns it off). New `'remember_days'` (default 90,
  renewed on every use; was a fixed 400 days).
- The sign-in password opens the library, the key and the central library in one step; no second prompt.
- A signed-in device reopens behind the logo only.
- Status chip: Saving… / Updating… / Saved / Offline / Connection problem. Same states underneath.
- No cloud marks or "Cloud only" filter in the library. Settings section renamed "Advanced: library and devices";
  "Keep all documents on this device" moved there.
- No change to encryption, storage or data. New test `tests/e2e-one-login.cjs`.

## v3.5.0 — one central library on chandyhack.com (not deployed; update prompt in docs/PRODUCTION-V3.5-UPDATE-HANDOVER.md)

Owner request (7 December 2026): a server-first system. Open the site, sign in, and every document and folder is
there on every device. Owner decisions: documents stay encrypted in the browser with the password key (model A);
confidential documents migrate, still password-encrypted. Includes all of v3.4.1–v3.4.3. Details:
`docs/V3.5-CENTRAL-LIBRARY.md`.

- **Central library on by default** (`'central_library' => true`; a missing key means on). The server's encrypted
  store is the authoritative library; each device keeps a cache that opens offline.
- **Fast changes:** sent about 0.5 s after saving. Other devices make a tiny revision check (`head`) every 2 s while
  in use, 5/15/60 s when idle, never while hidden, and at once on return, focus or reconnect. Measured 1.5–2.8 s
  locally.
- **Metadata first:** an empty device lists the whole library in 1–2 s; files download when opened and are checked.
- **Automatic migration** of every document already on a device, from any earlier version, resumable after an
  interruption, then read back and checked on the server. Report in Settings → Sync details. Local copies are kept,
  and *Free up space* is refused until the server copy has been checked. Identical files are listed, never deleted.
- **No lost updates:** document details are now written one change at a time on each device, so a sync can no
  longer overwrite a rename or move made at the same moment (a real race found by the tests).
- 300 documents: uploads back off when the server asks (HTTP 429), and the server allows 1 500 sync requests a
  minute per session. The library list draws 200 rows at a time with "Show more".
- No database change, no MySQL, no new cron or paid service. SQLite kept (assessment in the v3.5 document).
- New tests: `tests/e2e-central-legacy.cjs` (a real v3.4.1 library upgraded, interrupted and checked; an empty
  iPhone profile; SHA-256; folders both ways; sign out and in; unauthorised access refused) and
  `tests/e2e-central-scale.cjs` (300 documents).

## 3.6 — in development (Claude connector; not released, off by default)
- Claude connector (OAuth 2.1 + MCP endpoint + device bridge, Settings → Claude). Code written; end-to-end test `tests/e2e-claude.cjs` not passing yet. Do not deploy.
- Handover files: CLAUDE.md, CHANDYDOCUMENT_PROJECT_HANDOVER.md, OWNER_GUIDE_KH.md, CLAUDE_CONNECTION_GUIDE_KH.md, FEATURE_REGISTRY.md, DEPLOYMENT_AND_ROLLBACK_GUIDE.md.

## v3.4.3 — cross-device sync fix (not deployed; update prompt in docs/PRODUCTION-V3.4.3-UPDATE-HANDOVER.md)

Owner report (7 December 2026): 6 documents and 1 folder on Windows, nothing on the iPhone. Includes all of v3.4.1 and v3.4.2.

- **Cause:** the live site ran v3.4.1 (v3.4.2 was never deployed). A device that was not connected to sync made no
  library, and the chip said "Saved" after the local save only. `sync_enabled` may also be off in the live config.
- **Honest sync chip:** *Not syncing*, *Saved on this device only*, *Uploading…*, *Downloading…*, *Changes waiting*,
  *Fully synced* (only after the server acknowledged every change), *Offline*, *Sync problem*, *Other devices cannot
  join yet*.
- **Connect this device:** a signed-in device that is not connected offers once to connect with the ChandyDocument
  password. No codes, nothing deleted, both sides merged. A library made by an earlier version, with no
  password-sealed key, is fixed with one tap and the password.
- **Settings → Sync details:** local, cloud and server counts, waiting to upload or download, not synced (and why),
  devices, last sync, last error.
- **30-second check** while the app is open, so new documents arrive within about a minute.
- `api/session.php` reports `syncEnabled` (on/off only). `api/sync.php info` reports record and device counts and
  whether the account envelope exists.
- The unfinished Claude connector is **off by default** (`claude_connector` => false).
- New test `tests/e2e-sync-real.cjs` covers two independent browser profiles (computer and iPhone): 6 real files,
  a folder, an event, a task and a draft; byte-identical files after download; new documents, folders and moves
  both ways; sign out and in.

## v3.4.2 — stay signed in on every device, and everything syncs (not deployed; update prompt in docs/PRODUCTION-V3.4.2-UPDATE-HANDOVER.md)

Owner decision (7 December 2026): *"sign in once per device"* and *"sync everything"*. Includes all of v3.4.1.

- **Stay signed in:** after the first sign-in on a device, the app opens straight away, with no password and no
  screen lock. When the server session ends (idle, 12-hour limit, browser closed), a remembered-device token starts a
  new one by itself, and a request that was refused is sent again. Offline, the saved documents open directly. The
  token is random (256 bits), kept in an HttpOnly, Secure, SameSite=Strict cookie for up to 400 days, renewed on use.
  The server stores only its SHA-256.
- **Still ends it:** *Sign out* on that device, *Change password* or *Sign out everywhere* (every other device must
  sign in again), or signing a session out in Settings. `'stay_signed_in' => false` in `config.php` restores the
  screen lock and session limits.
- **Everything syncs:** confidential and restricted documents now sync to all devices too (still encrypted on the
  device; the server holds ciphertext only). The classification still decides what may be sent to the AI. The
  "keep on this device only" folder option is removed; folders a v3.4.1 device kept locally join the synced folders
  once, with their names, colours and icons, and nothing is moved. Meeting recordings still stay on the recording
  device.
- See docs/V3.4.2-STAY-SIGNED-IN.md for the trade-offs.

## v3.4.1 — Drive-style library folders, meeting folders, and news photographs (not deployed; update prompt in docs/PRODUCTION-V3.4.1-UPDATE-HANDOVER.md)

- **Library explorer:** folders and subfolders (8 levels), breadcrumb, folder cards with counts, colours and icons,
  grid/list view, sorting, quick access (pinned, favourites, recent), folder search. Folder menu from ⋯, right-click
  or long press: open, new subfolder, upload here, ask AI about this folder, check for misplaced documents, rename,
  colour/icon, move, favourite, pin, delete. Multi-select move/copy/delete. Drag-and-drop on computers. Upload into
  the open folder; folder import keeps its structure.
- **Safe by design:** deleting a folder shows how many documents it holds and sends them to the recycle bin; restoring
  puts each back in its folder. Optional starter folders are created empty, and **no document is moved without
  confirmation**. On-device suggestions (no AI cost); misplaced-document check moves only ticked items.
- **Device-only folders** are never synced. Documents moved into one become confidential (confirmed), so sync does not
  upload them. Synced folder records are end-to-end encrypted, and changes from two devices merge field by field.
  Existing documents and folder values are untouched by the update.
- **Calendar:** related documents per meeting, link documents, *Make meeting folder* (confirmed) under
  ឯកសារកិច្ចប្រជុំ, *Add notes* straight into it, *Open folder*.
- **Knowledge Centre:** can be limited to a folder and its subfolders. Two-line law titles (ច្បាប់ ស្តីពី split
  across lines) are now recognised by the document classifier.
- **News photographs:** the publisher's own feed picture, credited with a link to the source. The article's
  `og:image` is an owner opt-in. Otherwise a labelled illustration ("not a photograph of the event"). Downloaded on the
  server with SSRF protection, type/size checks and GD re-encoding; served only to signed-in users. Readers' browsers
  never contact news sites. See docs/V3.4.1-NEWS-IMAGES.md.
- **News layout:** featured story, large photo cards, category sections, full article page with related stories,
  thumbnails in the archive and search, photo on the home card, lazy loading, fallback when a photo fails.
- **Fixes:** a long press no longer swallows a quick tap made right after its menu closes; an IPv6-literal address
  (`https://[::1]/`) is now refused by the news address check before any lookup.

## v3.4.0 — Global Intelligence Centre: daily Khmer world briefing (not deployed; update prompt in docs/PRODUCTION-V3.4-UPDATE-HANDOVER.md)

- **New menu item ព័ត៌មានប្រចាំថ្ងៃ** and a home-screen card: a world briefing prepared on the server every morning
  (collection from 05:00, ready by 06:00 Phnom Penh time), stored there, so it is ready when the app is opened.
  Edition date, update time, next briefing and an older-edition warning are always shown.
- **Free legal sources only:** 12 outlets and official sources (BBC, Al Jazeera, France 24, Guardian, CNBC, CNA,
  UN News, ASEAN, AKP, Khmer Times; Nikkei Asia and FT headline only, never fetched past the paywall). No paid news API.
- **Server pipeline:** parallel feed fetch → filter (age, future dates, sport/celebrity/opinion) → group the same event
  across outlets → rank by importance → optional AI: cheap model selects and categorises, writing model produces formal
  Khmer summaries (cached), then the executive overview. Retries until 10:00. Partial editions are filled in later.
  On failure, the last real edition is shown with its date. Nothing is invented.
- **Each story:** Khmer and original headlines, publication and event dates, quick/detailed modes, facts with source
  references, countries/organisations/people, background, why it matters, implications, Cambodia/ASEAN relevance only
  where genuine, uncertainty, every source with link. Analysis is marked separately from facts.
- **Breaking news** in a separate block (new/updated/earlier). Cheap feed checks, AI only for major stories. The morning
  edition is never changed. Manual *Check now*. Optional notifications while the app is open.
- **Ask AI per story**, grounded in that story's sources with [n] references. It never receives library documents.
- **Read aloud** (whole briefing or one story, pause/skip/speed), **archive** by date with search and filters,
  **bookmarks, notes and followed topics** (encrypted library, synced), **Word / print / share / save to library**.
- **Cost control:** AI off by default (headlines-only edition at no cost). Separate news budget (USD 1.50/day, 30/month)
  checked before every AI call. Cost estimate in the app and `docs/V3.4-NEWS-COSTS.md` (standard ≈ USD 30/month).
- **Security:** feed text treated as untrusted data; XXE-safe parsing; HTTPS only; Ask AI article fetch limited to the
  feed's own site with private-IP and DNS-rebinding protection; the cron script runs from the command line only, with a lock.

## v3.3.1 — presiding official (អធិបតីភាព) in meeting reading and the calendar

- **Schedule reading** now extracts the presiding official separately: the full text exactly as printed
  (honorific, name and position), plus the name and the position on their own. It recognises
  ក្រោមអធិបតីភាពដ៏ខ្ពង់ខ្ពស់, ក្រោមអធិបតីភាព, ក្រោមការដឹកនាំ, ដឹកនាំដោយ, ប្រធានអង្គប្រជុំ (and English "Chaired by").
- **Never confused, never invented:** the server checks the AI's answer. A presiding official who is also the
  person signing the letter or an invited person is highlighted *"please check"*. Name/position parts that are not
  word for word in the full text are dropped. With no presiding expression in the document the field stays empty.
  If the AI missed one that is printed in the document's text, it is taken from that text and marked for checking.
- **Shown prominently:** a highlighted *អធិបតីភាព* block right under the title in the meeting details, one line in
  the upcoming list and on the home screen, in reminders (in-app banner, and notifications when titles are shown),
  and in the review card after scanning (editable).
- **Meeting form:** a dedicated *អធិបតីភាព* group (full text as printed, name, position and title).
- Existing meetings are unchanged; their existing *chair* text is shown as the presiding official.

## v3.3.0 — sign in and everything syncs (not deployed; update prompt in docs/PRODUCTION-V3.3-UPDATE-HANDOVER.md)

- **Automatic sync with the sign-in password** (owner decision of 4 December 2026, trade-off in
  `docs/V3.3-ACCOUNT-SYNC.md`): signing in switches on the library and connects the device to the one encrypted cloud
  library; no sync button, recovery code, pairing or extra password in normal use. The library key is sealed on the
  device with the password (PBKDF2-SHA-256 600,000 + HKDF + AES-GCM); the server never holds it in plaintext.
  Changing the password re-seals it. Libraries set up with v3.2 gain the sealed key at the next sign-in on a device
  that already syncs.
- **More is synced:** Knowledge Centre history and preferences, in addition to documents, folders, annotations,
  notes, Ask AI conversations, calendar, projects, tasks, meeting records and drafts.
- **Protection:** first sync on a device only adds and merges; a *"Remove many documents?"* question before many
  documents are removed at once (in either direction; *Keep* restores them); documents classified confidential or
  restricted are not uploaded.
- **Indicator:** always visible while sync is on — *Syncing…* / *Saved* / *Offline* / *Sync problem*.
- Recovery codes, pairing, turning off and key change moved to Settings → *Sync between devices* → **Advanced**.
- v3.3 ignores synced item kinds from newer versions. **Rollback package v3.2.1** (v3.2.0 + the same tolerance)
  in `dist/archive/`.
- Fixed during development: a stray closing tag in the new Settings markup collapsed the Settings sheet on phones
  (found by the targeted tests, never released).

## v3.2.0 (release candidate for staging — not deployed)

Nothing that was off is switched on. Live site: still v1.8.2.

- **Automatic encrypted backups** (off by default; daily / weekly): fully automatic into a chosen folder on Chrome/Edge
  computers (each backup checked, newest 3/7/14 kept, other files untouched); a reminder bar on Android / iPad / iPhone,
  where web apps cannot save files on their own.
- **Retention controls:** bin auto-empty after 30 / 90 days (off by default, asks first, only items covered by a newer
  checked backup); server usage logs kept `usage_log_months` (24).
- **Read aloud** for Knowledge Centre answers, Ask AI answers and Writing drafts — device voices only, sentence by
  sentence, stop at any time; ⚙ shows the Khmer / English voices with a *Test* button; no fallback to an English voice
  for Khmer.
- **Check the server** now shows whether PHP's opcache **JIT** is on. The WebKit CI found that PHP 8.2 with JIT on
  crashes (segfault in a resumed generator) while streaming AI answers; with JIT off — the usual shared-hosting
  default — and on PHP 8.3 the same tests pass. The staging plan asks for JIT off on the staging subdomain only.
- **Testing:** WebKit (iPhone / iPad) suites run on a GitHub-hosted Linux runner (test-only, mock AI, no secrets),
  on PHP 8.2 and 8.3; runner option `--webkit`; each suite keeps its server logs. `e2e-library-ipad` acknowledges
  the v3.1 wrong-password alert like the Chromium suites.
- **Docs:** staging plan for v3.2 with a cPanel capacity sheet, device checklist (`docs/STAGING-DEVICE-CHECKLIST.md`),
  every remaining feature explained (`docs/REMAINING-FEATURES.md`).

## v3.1.0 (release candidate — not deployed) — completion round

Nothing that was off is switched on: sync, recording, Google Drive keys and signed updates stay off until the owner
enables them. Live site: still v1.8.2.

- **Fix found in the release regression:** the wrong-attempts warning no longer replaces a dialog that is already open
  (the first-run privacy notice); it waits until that dialog is answered.
- **Security:** sign-in and access history with a warning after wrong attempts, signed-in sessions with sign-out and
  "sign out all other devices"; every new backup is decrypted and checked before it is saved; any backup file can be
  checked with its password; a sync recovery code can be checked against the current key.
- **Signed updates (off until the owner creates a key):** `tools/sign-release.mjs` signs a list of file hashes
  (ECDSA P-256); the running app checks a waiting update before it takes over and refuses a tampered one. Detection,
  not prevention — limits written in `docs/SECURITY-ARCHITECTURE.md` §7a.
- **Calendar:** public holidays from the owner's official list (pasted or .ics; never computed), warning for a
  meeting on a holiday, travel time with "leave by" and a time-to-leave reminder, meeting outcome, maps only on a tap
  after a notice (address only).
- **Tasks:** reminders on tasks themselves.
- **Meetings:** time marks while recording, play from a mark; library search also finds words in drafts, minutes and
  their meeting records, and recording-mark notes; ticked responsibilities with a date can become calendar deadlines
  (marked AI, "date uncertain", with the source words).
- **Writing:** Word header, footer, page numbers and logo; the same in print / Save as PDF; a names-and-titles register
  checked on the device (known wrong spellings, near misses, wrong titles) with changes only on "Use".
- **Knowledge Centre:** questions kept and listed per project.
- **Library:** folder suggestions from where similar documents are filed (on the device).
- **Windows / ChromeOS:** "Open with ChandyDocument" for PDF, Word, images and text; app-icon shortcuts; files open in
  the existing window and wait for sign-in.
- **Hosting check:** SQLite write/read and WAL test, the app's own file count, "ready for sync" summary;
  `check-env.php` reports pdo_sqlite.
- **Fix:** the Settings sync line now names the actual error code when a sync fails.
- **New tests:** e2e-backupcheck, e2e-signedupdate, e2e-launch, e2e-calplus, e2e-transcript, e2e-syncchip,
  e2e-syncwork, e2e-gdrive, e2e-hostcheck; new steps in e2e-write and e2e-work; unit tests in calcore, writecore,
  workcore.
- **Documents:** `docs/STAGING-PLAN.md`, `docs/DECISIONS.md`; completion report, tracker, hosting check, security
  architecture and testing report updated.

## v3.0.0 (release candidate — not deployed) — integrated release

- Version 3.0.0 combines v2.2 – v2.9 (document management and OCR, Knowledge Centre, projects and two-document
  reading, secretary, writing, minutes and recording). Nothing is switched on that was off before: sync, recording
  and Google Drive keys stay off until the owner enables them.
- **v2.9 review:** working-day simulation across a tablet and a phone (`tests/e2e-workday.cjs`) — morning
  briefing, preparation, pen notes and an AI answer, minutes → tasks, sync to the second device, drafting with a
  consistency check and Word export, changes merged both ways, nothing readable on the server.
- Fixes found in the review: OCR progress line overwrote "paused" after Pause (button state race); a recording's
  saved length became 0 when the last audio piece arrived after Stop; on a second device, task suggestions, the
  consistency check and copy-for-editing now read the text of a cloud-only document on the device; on the
  smallest phones (iPhone SE) the home screen keeps the bottom bar's real height free ("Continue reading" was
  hidden behind it).
- Preview v3.0: says Ask AI is simulated and that handwriting is not really read; no server calls.
- Release documents: `docs/V3.0-FEATURE-COMPLETION.md`, `docs/SECURITY-ARCHITECTURE.md`, `docs/COST-REPORT.md`,
  `docs/USER-GUIDE-KM.md`, `docs/DEPLOYMENT-ROLLBACK-PLAN.md`; testing report updated.
- Test runner: a reused output folder no longer crashes the snapshot step; `e2e-record` and `e2e-workday` added.

## v2.7.0 (part of v3.0) — minutes and recording

- **Minutes from a meeting record** (Writing): paste notes or a transcript; the AI drafts topics, decisions,
  proposals, responsibilities and open questions from the record only. Each decision / responsibility shows the
  words it rests on; an item whose words are not in the record is left unticked; a proposal is not listed as a
  decision. The result is an editable draft headed "prepared by AI — not approved"; ticked responsibilities can be
  added to Tasks. Simulated AI only so far.
- **Meeting audio recording — off by default.** With `allow_recording` set by the owner: a Record button in
  Writing, a confirmation before anything is recorded, a red indicator with the time on every screen, pause /
  resume / stop / delete, storage in encrypted pieces on the device only, retention choice, Lock stops and saves
  first. Without the setting the site forbids the microphone as before. **No speech-to-text**: that needs a
  speech service and the owner's approval.

## v2.6.0 (part of v3.0) — official writing

- **Writing** (Work → សរសេរ): drafts and templates, encrypted and synced like projects.
- **AI first draft** from instructions, stated facts and an optional template; missing facts stay as `[ … ]`.
- **Check spelling and wording**: suggestions quote the exact words, are checked against the text, and are applied
  only when accepted; the earlier wording is kept as a version; **Changes** shows what was added and removed.
- **Translate** (Khmer, English, French, Chinese) beside the original, with uncertain terms listed.
- **Check against another document** for dates, figures, names and terms that do not match.
- **Edit a copy** of a library document's text (the original is never changed).
- **Export**: Word (.docx — paragraphs, font, spacing, margins; not full Word compatibility), plain text, print /
  save as PDF, or a Word copy into the library.
- **Redacted copy for sharing** (PDF, scan, photo): marked areas are painted black into page pictures and exported
  as a new picture-only PDF; the app re-opens the file and checks it holds no text or properties before handing it
  out.
- New endpoint `api/write.php` (same sign-in, CSRF, limits and budget checks as the other AI endpoints; content is
  wrapped as data; nothing logged but metadata).

## v2.5.0 (part of v3.0) — personal secretary

- **Work → Today**: a morning briefing (today's meetings, overdue items, deadlines of the next 7 days, documents
  needing attention with the reason for each, follow-ups, coming meetings, documents for today), an **evening**
  view (completed, still open, tomorrow) and a **weekly summary**. All of it is put together on the device from
  saved meetings, tasks, projects and document details — no AI request, nothing invented.
- **Prepare** for a meeting (from *Today* and from the meeting's details in the calendar): the invitation, agenda,
  project documents, earlier meetings on the same subject, decisions, open issues and tasks. *Ask AI for a
  briefing* is a separate step: one question in the Knowledge Centre limited to those documents, with sources.
  Documents under a "never send to AI" rule are left out.
- **Follow up / awaiting reply** in a document's menu makes a follow-up task linked to the document.
- **Suggest tasks from this document (AI)**: one request (new `api/tasks.php`); each suggestion shows the exact
  words it rests on, a quote that is not in the document is flagged and left unticked, a date read by the AI is
  marked "please check", and nothing is added until the ticked ones are confirmed. Only tested with the
  simulated AI so far.
- Not in this step: reminders for tasks without a calendar event, Cambodian public holidays (needs an approved
  list), Google / Outlook / Telegram links (need approval — third-party services).

## v2.4.0 (part of v3.0) — step 2: reading two documents

- **Tabs** above the page for the documents opened since signing in; each keeps its reading position.
- **Side by side**: a second saved document (PDF, Word, photo…) opens read-only next to the first, with its own
  page and zoom and a divider that can be dragged (width remembered; one above the other on a narrow screen).
  The pen and the AI tools keep acting on the first document only. *Ask AI about both* opens the Knowledge Centre
  limited to the two documents. Locking closes the second document and forgets the tabs.
- PDF tools (merge, split, rotate…) are **not** started: they need a PDF-writing library, which is the owner's
  decision.
- Fix: asking about the same words in a different document within 15 s was refused as a duplicate request.

## v2.4.0 (part of v3.0) — step 1: project workspaces, tasks, advanced search

- **Work** (ការងារ) in the navigation: **projects** and **tasks**.
  A project links documents (they stay where they are; one document can be in several projects), calendar
  meetings, tasks, milestones, decisions, outstanding issues and notes, with a dashboard (counts, overdue, next
  deadline) and one **timeline** that says what each date is. *Possibly related documents* suggests library
  documents to add (worked out on the device). Removing a document from a project, or deleting a project, never
  deletes a document; a deleted project's tasks are kept.
- **Tasks**: due date and time, priority, subtasks, repeat (daily / weekly / monthly — ticking one keeps it and
  opens the next), grouped as overdue / today / next 7 days / later / no date / completed.
- **Ask AI about this project** and **Summarise the project** open the Knowledge Centre limited to the project's
  documents. A project can have its own AI rule (normal / ask first / never); the stricter of the project's rule
  and the document's own label applies to every AI request.
- **Advanced search** in the library: title, content, institution, person, document number, subject, date range,
  category, status, tag, project, notes and saved answers — combined, on the device, nothing sent. Institution and
  person are looked for in the document's text (there is no separate register of people or institutions).
- Stored encrypted in the library (one new entry, `work`) and synced like the calendar. No storage migration.
- The server's double-tap protection no longer refuses the same words asked in a *different* document.

## v2.3.0 (part of v3.0) — AI Knowledge Centre

- **Knowledge** (ចំណេះដឹង) in the navigation: search and ask across the whole saved library.
  *Search on this device* reads only the text already kept on the device (text layers, Word text, on-device OCR)
  and makes no request. Khmer questions work without spaces between words.
- *Ask AI* sends the question and **only the passages the device search chose** (at most 16, never whole
  documents). Restricted documents are left out before anything is sent and the screen says so; confidential ones
  are named and need a yes. Modes: answer, summary, analysis across documents, contradictions, history.
- Every statement cites numbered sources with a quote. Each quote is checked on the device against the original
  passage and marked when it is not found; citations of sources that were not sent are dropped. When the passages
  do not contain the answer the app says so instead of answering.
- Sources open the document at the page. A **relationship map** shows documents linked by reference numbers, tags
  and similar content. The last 30 questions are kept (encrypted, this device).
- **Saved preferences** for answers (length, preferred terms, notes): plain text you can read, change or delete,
  sent with each question. The AI is not retrained by them.
- An answer can be read aloud only when the device has its own Khmer voice (no speech service is used).
- Not included: questions by voice (browser speech recognition sends audio to the browser vendor — needs the
  owner's decision); meaning-based (embedding) search — see docs/V2.3-DESIGN.md for why and what is used instead.
- AI rules now also cover schedule reading and handwriting transcription (they were not checked before).
- Stored text per document raised from 40 000 to 400 000 characters.

## Testing infrastructure

- `node tests/run.mjs`: runs the suites affected by what changed (`--changed`), by area or by name, always with the
  security / encryption / sync / data-integrity set; `--full` for checkpoints. Each run tests a snapshot copy, so
  work continues meanwhile. See docs/TESTING-STRATEGY.md.

## v2.2.0 (part of v3.0) — step 4: recent, timeline, keep on this device, version comparison

- **Recent** and **Timeline** filters in the library. Timeline entries say which date they are ordered by (the
  document's own date, the date added, or the date revised) under month headings.
- **Keep on this device** (per document, or *Keep all* under the *In the cloud* filter) downloads synced documents
  so they open without a connection. **Free up space** removes only this device's copy, and only after the
  encrypted cloud copy has been checked (every piece present; first and last piece of each file downloaded and
  verified). Refused offline, or when the files here differ from the synced ones. Needs sync switched on.
- **Compare with the previous version** in *Versions*: sentences added and removed, worked out on the device from
  the stored text — nothing is sent. A sentence comparison, not a legal redline.
- **AI rules cover every document in a request**: in Compare mode both documents are checked; one restricted
  document blocks the request, confidential ones are named in a single question.
- Fixed: handwriting on a reopened document could stay invisible on a busy iPad until the page was touched — ink
  is now drawn as soon as a page comes near the screen, not only once its image has finished rendering.

## v2.2.0 (part of v3.0) — step 3: on-device Khmer/English OCR

- **Read scans and photos on this device (OCR)** — Settings, off by default. Tesseract.js 7 with Khmer + English
  data, served from this site only (no CDN), about 8 MB downloaded once per device and kept for offline use.
  Scanned PDF pages and photos in the library are read in the background on the library screen.
- Honest results: each page's confidence is kept; unclear pages (< 70 %) are listed in *Details* to check against
  the original; unreadable pages (< 45 %) keep **no** text. The original document is never changed.
- Sideways and upside-down photos are turned automatically; table borders are removed on a copy before reading.
- Library search also finds words **inside** documents' text (text layer, Word, or OCR) — "found in the text".
- *Details* shows how the text was read and offers *Read the text again*.
- Fixed: Safari/WebKit drew some scanned (JPEG) PDF pages blank — PDF.js's own JPEG decoder is now used everywhere.

## v2.2.0 (part of v3.0) — document management (steps 1–2)

Not deployed. **No storage migration**: new optional fields in the encrypted document details; documents saved by
earlier versions work unchanged. Organisation suggestions are computed **on the device**; nothing is sent anywhere.

- **Details** (document menu): category (official letter, invitation, report, law, draft law, sub-decree, prakas,
  memorandum, policy, minutes, presentation, personal note, correspondence, other), status (draft, under review,
  awaiting response, approved, finalised, archived), classification, the document's own date, tags. Labels appear
  in the library list.
- **Classification and the AI**: *confidential* documents ask before anything from them is sent to the AI, naming
  the document (the answer is remembered 15 minutes); *restricted* documents are never sent (the reason is shown).
  General questions in Ask AI are not affected. A label is not security by itself and the app says so.
- **Suggestions**: name (from the subject line, number and date; renaming is never ticked by default and the
  original file name is always kept), category, document date and tags — each applied only if ticked.
- **Related documents** with the reason ("refers to 123/25", "shared tags", "86 % similar", "same folder"); a
  probable revision can be **linked as a new version**.
- **Versions**: the library shows the current version with "2 versions"; any version can be opened or made
  current again. Nothing is deleted.
- **Recycle bin**: deleting moves a document to the bin (on every synced device); *Restore* or *Delete
  permanently* (asks again). Nothing is removed automatically.
- **Duplicates**: saving a file identical to one already in the library shows a warning; both are kept.
- **Nested folders** (`Ministry/Department/2025`, up to 4 levels) with parent and sub-folder chips.
- The readable text of each saved document is kept encrypted on the device for the above.
- **Import many documents** (library → *Import many documents*): several files, or a whole folder where the browser
  offers one (not on iPad/iPhone Safari). Each file is saved as soon as it is read; identical files are skipped
  (or kept, if ticked); sub-folders become nested folders; files that cannot be imported are listed with the reason;
  *Pause*, *Cancel*, and choosing the same files again continues an interrupted import. A full device stops it.
- **Reading the text** of documents that have none yet happens on the device while the library is showing (PDF text,
  Word, ODT, RTF, DOC, TXT); scans and photos are marked as needing OCR — no text is guessed.

## v2.1.0 (part of v3.0) — sync between devices, end-to-end encrypted

Not deployed, and **switched off by default** (`'sync_enabled' => false` in `app/config.php`). Turning it on for
chandyhack.com needs the owner's approval. Nothing changes for a device until its user turns sync on in Settings.
**No storage migration**: the IndexedDB version is unchanged; sync settings live under new `sync:` entries.

- **Settings → Sync between devices**: shows what will be sent (document count, size, meetings), offers a backup
  first, shows a **26-character recovery code** (print it or write it down; the last 4 characters must be typed
  back), then encrypts, uploads and **reads everything back to check it**. Nothing is removed from the device.
- **Encrypted on the device** with standard WebCrypto (AES-GCM-256, HKDF, HMAC, ECDH P-256). The server stores
  ciphertext under opaque names; it never has the key, titles, text or file contents (checked by the tests on the
  server's files).
- **Second device**: pairing (8-digit number typed on the existing device; both screens show the same 6-digit
  number before the key is sent) or the recovery code. A **family recovery code** can be made as well.
- Documents from another device appear with ☁ and are **downloaded and checked when first opened**.
- **Edits on two devices are merged** (field by field, meetings and conversations by id, pen strokes as sets);
  an edit beats a deletion; real clashes are kept in *Changes that clashed* so nothing is lost silently.
- **Never changes what is in use**: the open document, notes being typed, a calendar form — their updates wait.
- Deleted items stay **30 days** in the server bin; the last 20 versions of each item are kept.
- **Devices** list with *Remove*: a removed device stops syncing at once and keeps its own documents.
- Backup files never contain sync keys or device tokens.
- **Two-step sign-in** (Settings → Two-step sign-in, off until turned on): after the password, a 6-digit code
  from an authenticator app (the RFC 6238 standard; key shown on screen or opened as an `otpauth://` link — no QR
  code yet). Each code works once; ten one-time backup codes are shown once (only their hashes are stored); wrong
  codes count toward the same lock-out as wrong passwords; turning it off or renewing backup codes needs the
  password and a code. It protects signing in to the server, not unlocking documents already on a device.
- **Unlock with fingerprint or face** (Settings, per device, off until turned on): the device's own authenticator
  (WebAuthn with the PRF extension) unlocks a copy of the password encrypted on that device; signing in then works
  exactly as if it were typed (two-step sign-in still asks for its code). Devices that cannot do this securely say
  so. Changing the password switches it off. Tested with a *virtual* authenticator only; real devices still to test.
- **Change the sync key** (Settings, and offered after removing a device): makes a new Library Key and recovery code,
  removes every other device, downloads anything that was only in the cloud, uploads everything again under the new
  key, reads it back, and only then tells the server to switch and delete the old copy. If it is interrupted, the
  old key and recovery code keep working (or the switch is finished at the next sync). Nothing on the device is
  deleted. A removed device that still has the old key can no longer add itself back.
- Fixes found while building it: the document list could show an older result when two refreshes overlapped.

## v2.0.0 — ChandyDocument: calendar and schedule reading

Not deployed: https://chandyhack.com stays on its current version until you approve. **No storage
migration**: the encrypted library, notes, conversations, annotations, settings, sign-in, the API key and
the server configuration are kept and read exactly as before. The calendar is a new, separate encrypted
record on each device. Built on v1.9.0.

### New name and logo
- The app is now **ChandyDocument** everywhere: the sign-in screen (logo, name, Khmer tagline), the home
  screen, the installed icon, splash screens, the browser tab, the manifest and the version line
  ("ChandyDocument · កំណែកម្មវិធី v2.0.0").
- New logo: an indigo square with a white document, a "C" arc and an amber dot. Icons for Android
  (normal + maskable), iPhone/iPad (home-screen icon + 20 splash screens) and computers.
- Internal storage names (`mas.` settings, the `mas-vault` database) and the manifest id are unchanged on
  purpose, so installed copies, saved documents and sign-in keep working; an installed app may keep its old
  name under the icon until it is re-added to the home screen (Android usually updates it by itself).

### Personal calendar (on the device, encrypted)
- **Month, week, day and "upcoming" views**, search, today/previous/next, Khmer numerals and dates,
  Cambodia time (UTC+7).
- Add / edit meetings: title, date, start–end (no time = all day), place and room, organiser, chair, participants,
  agenda, notes, category (meeting · event · personal · deadline, each with its colour), reminders, repeat (daily / weekly / monthly / yearly, optionally until a date), instructions. The reply-by date and contact are kept when read from a letter.
- **Clashes are shown** (two meetings at the same time) but never blocked.
- **Nothing is overwritten or deleted silently**: deleting asks first; a cancelled meeting stays visible
  (crossed out) and can be restored; every change keeps a short history inside the event.
- **Linked to the original document**: a meeting read from a letter opens that letter at its page.
- **Reminders, as many as needed per meeting** (up to 20): one tap for 30 minutes, 1 hour, 2 hours,
  the day before (same time), 2 days, a week before, **the evening before at 19:00** and **the same morning
  at 07:00**; plus custom ones — "N minutes / hours / days before" or "N days before at HH:MM". New meetings
  start with his **default reminders** (the day before, 1 hour and 30 minutes before — changeable in the
  calendar menu). Exported .ics files carry every reminder, so the phone's own calendar rings them too.
- In the app: a banner, and a system notification if allowed. The notification text is private by default
  ("You have a meeting at 14:30" — the title only if he switches that on). A reminder missed while the app
  was closed is shown when it is opened again (up to 6 hours late, marked "late"), never after the meeting.
- **What each device can and cannot do** is explained in the calendar menu (ការរំលឹកដំណើរការយ៉ាងដូចម្តេច),
  with the current device marked:
  - Android (Chrome / installed app): reminders while the app is open or recently in the background; not
    when it has been closed for a while or the phone saver stops it.
  - iPhone / iPad: no reminder when the app is closed — Apple allows that only with server "push", which is
    not part of v2.0 (a possible later server feature). Not tested on a real iPhone.
  - Computer: only while a browser tab with the app is open; "do not disturb" can hide it.
  - Inside Telegram / Facebook browsers: no notifications at all — open the app itself.
  - **Reliable everywhere: "add to the phone's calendar (.ics)"** — the phone's own calendar then reminds
    him even when ChandyDocument is closed.
- Stored inside the encrypted vault like documents (AES-GCM with the device key). It is not sent to the
  server. If the stored calendar cannot be read, the app refuses to save over it.
- Included in the encrypted backup file (⚙ → Backup) and restored on a clean device. A restore does not
  merge into a calendar that already exists on the device: that device keeps its own.

### Reading meeting invitations into the calendar ("ស្កេនកាលវិភាគ")
- From the home tile, the calendar, the reader toolbar or the library menu: scan a letter with the camera,
  choose a file (PDF, photo, Word), or use the document that is open / a saved one.
- The AI reads up to 8 pages and returns each meeting: title, date and time, place and room, organiser,
  chair, participants, agenda, reference number, reply-by date and contact. Taught with the layouts of the
  three real letter types you sent (label table "កម្មវត្ថុ / កាលបរិច្ឆេទ / ទីកន្លែង…", Council of Ministers
  letter with RSVP, workshop invitation), Buddhist-era years, Khmer numerals and ព្រឹក / រសៀល / ល្ងាច.
- **Quick confirmation before anything is added**: each meeting is shown as an editable card with the
  exact sentence it came from ("show in document" jumps to the page). Fields the AI is unsure of are
  highlighted. When everything is clear, one tap adds it.
- **Never invents**: a date or time that does not appear in the quoted sentence is marked uncertain; a
  meeting without a date cannot be added until a date is typed; empty fields stay empty.
- **Programmes, postponements, cancellations and duplicates**: several meetings from one letter; a
  postponement moves the existing meeting (you confirm); a cancellation marks it cancelled (not deleted);
  the same meeting read twice is recognised as a duplicate; an update fills only empty fields.
- An RSVP deadline can be added as its own reminder.
- **Dates are never mixed up**: the AI is told the five kinds of date a letter contains (issue date, dates of
  cited references, the meeting date, the reply-by date, the old date of a postponed meeting) and where each
  belongs. If the meeting date equals the letter's issue date it is always highlighted with "please check";
  if the only date is the issue date, the meeting date stays empty. When the printed weekday does not match
  the date (e.g. "ថ្ងៃច័ន្ទ ទី២៣" but the 23rd is a Wednesday) the date is highlighted with an explanation.
- **Dress code** (សម្លៀកបំពាក់ / ឯកសណ្ឋាន …) is read into its own field, shown in the meeting and in the
  exported calendar entry.
- Also taught: tables and programmes, numbered memos, e-mail printouts and English / French letters.
- Documents leave the device only when he chooses to read a schedule, through the same server and the same
  AI consent as the other AI features. Nothing is sent automatically, also not for shared files.
- Optional cheaper model first (`schedule_model_fast` in `config.php`, off by default): its answer is used
  only when every meeting is complete and high-confidence, otherwise the main model reads the letter again.
  Which model is best for Khmer letters has **not been measured with the real API yet** — see
  docs/SCHEDULE-MODEL-COMPARISON.md.

### Home dashboard and navigation
- Home shows **today's meetings** and the next upcoming ones next to the shortcuts (six tiles now, with
  "ស្កេនកាលវិភាគ").
- **Main navigation**: a rail on the left on tablets and computers, a bottom bar on phones (Home ·
  Documents · Calendar · Ask AI · Notes; Scan and Settings stay in the toolbar on phones). Hidden in the
  reader and when the conversation fills a phone screen.

### Share to ChandyDocument (Android)
- Installed on Android, ChandyDocument appears in the share menu (from Telegram, Files, Gallery…). A shared
  file opens in the app; for a letter it asks whether to read the schedule. iPhone/iPad do not offer this
  for web apps (Apple limitation): use "choose a file" instead.

### Hosting check (for planning v2.1 sync)
- ⚙ → **ពិនិត្យម៉ាស៊ីនមេ**: PHP version, extensions (MySQL, sodium…), upload and memory limits, disk
  space PHP can see, whether `storage/` is outside the public folder. Signed-in only; shows configuration
  facts, no secrets. It lists what PHP cannot see (cPanel quota, file-count limit, MySQL count, cron,
  backups) — see docs/HOSTING-CHECK.md for checking those in cPanel.

### Server changes
- New: `public/api/schedule.php`, `public/api/hosting-check.php`. Changed: `app/lib/AiCall.php` (error codes
  returned instead of thrown for the schedule reader), version number, names.
- New optional settings in `app/config.sample.php`: `schedule_model`, `schedule_model_fast`,
  `schedule_effort`, `schedule_eval_allowed`. **None is needed**: an existing `config.php` works unchanged
  (the main model and "medium" effort are used).

### Reliability fixes found while testing v2.0
- The previous version's page kept by a browser without a service worker (Telegram etc.) with the new
  scripts now stops quietly and loads the fresh page, instead of an error before the reload.
- The update keeper also refreshes the three new calendar files.
- Locking saves the calendar before clearing it from memory (an early v2.0 build could have lost changes
  made just before locking).
- Phones: the reader toolbar keeps one row (the schedule button lives on the home screen there).

## v1.9.0 — Premium interface redesign

Not deployed: the live site stays on v1.8.2 until you approve. **No storage migration**: the encrypted
library (IndexedDB), notes, conversations, annotations, settings, sign-in and the server configuration
are not read differently or changed. Only the app's program files change; the v1.8.1/1.8.2 update
keeper (`update.js`) and service worker are kept as they are and simply move every copy to 1.9.0.
Built on the released v1.8.2 package (verified against the ZIP that is live).

### One layout, two themes
- **Light — "Frosted Executive"**: white and lavender frosted-glass surfaces, soft depth.
- **Dark — "Midnight Intelligence"**: deep navy, translucent panels, restrained blue-lavender glow.
- Both share exactly the same layout: switching theme (⚙ → ពណ៌ផ្ទៃ: ភ្លឺ / ងងឹត / ស្វ័យប្រវត្តិ) changes colours
  only, never the position of a button. "Automatic" follows the device's light/dark setting.
- PDF pages keep their original colours in dark mode (the small dimming filter of earlier versions is gone).
- Clearly written Khmer labels on all four pen modes on tablets (ប៊ិច AI · ប៊ិចកត់ត្រា · ប្រៀបធៀប · អូសទំព័រ);
  each mode has its own colour (indigo, teal, blue/red, grey), on the toolbar, the floating pen bar and the
  frame around the page.

### Screens
- **Home**: date and title, five large shortcuts (បញ្ចូលឯកសារ · ស្កេនឯកសារ · សួរ AI · កំណត់ត្រា · បណ្ណាល័យ),
  a "continue reading" card for the last document (page, progress), and the encrypted-storage status.
- **Library**: grid of document cards (page preview, file-type badge, name, date, pages) or a compact list
  for large collections — one tap to switch, remembered on the device. Search, folders, favourites,
  rename / move / delete work as before.
- **Reader**: floating rounded toolbar, the document in a rounded frame with more space around the page,
  solid floating pen bar (no blur over the page, so drawing is not slowed).
- **AI answers and comparison**: rounded cards, coloured section labels (សេចក្តីសង្ខេប / អត្ថន័យ), quotes in a
  tinted box, passages A and B in blue and red, «សួរបន្ត» highlighted.
- **Ask AI**: opens as a resizable split screen — document on the left, conversation on the right
  (wider than the answers panel; drag the handle; its width is remembered separately). Scope buttons,
  bubbles, typed / handwritten input and the writing area restyled; functions unchanged.
- **Notes**: notebook-style lined page, rounded tools and export buttons.
- **Scanner, sign-in, settings, dialogs, notifications**: same style; settings in grouped sections; the
  version is shown clearly ("កំណែកម្មវិធី v1.9.0").

### Performance and accessibility
- Glass blur only on surfaces that never cover the document (toolbar, side panel, home, sign-in,
  dialog backdrop). Everything floating over a page is solid.
- New setting ⚙ → **បែបផែនរូបភាព** (ស្វ័យប្រវត្តិ / ពេញលេញ / សាមញ្ញ): "Automatic" switches to simple solid surfaces
  on devices with little memory or few processor cores, in browsers without blur, and when the system
  asks for reduced transparency.
- Animations are short colour changes only, and are switched off when the system asks for reduced motion.
- No new libraries and no new fonts to download (Noto Sans Khmer, bundled, as before). AI usage unchanged.

### Quality-assurance pass before release (all found by testing, all fixed)
Reliability
- Opening a saved document while the device's storage refused writes showed a false "could not open"
  message (the document had opened; only the "last opened" bookkeeping failed). It now opens quietly.
- Sign-in under a slow start: a password typed before the app had finished loading could be wiped. The
  sign-in button now stays disabled until the app is ready, and what was typed is kept.
- Firefox: the library never appeared on some machines, because the browser's storage-permission question
  could wait forever. The app now waits at most 4 s for it and carries on.
- Ask AI: a quick double-tap on Send became Send + Stop (the second tap landed on the Stop button), so
  the answer was thrown away. A Stop tap within 0.8 s of sending is now ignored.
- AI answers: when the server never began answering, the app reported "connection interrupted" after
  40 s. That was misleading, because the server's opening padding counted as the start of an answer.
  Now the app reports "took too long" after 45 s, and only real answer text starts the stall timer.
- An empty (0-byte) file opened as a blank page; it now says the file is empty (failed download).

Security (defence in depth; the strict Content-Security-Policy already blocked script)
- Word, ODT, RTF and text documents are now cleaned after conversion: script, frames, forms and `on…`
  handlers are removed, and so are links that are not web, mail or page-internal addresses. A Word file
  could previously place a `javascript:` link in the page. It could not run (CSP), but it is now removed.
- ODT conversion: font sizes, alignment and picture types from the file must be well-formed before they
  are written into the page (a crafted file could close the style attribute).

Layout (found by the 28-profile device sweep and the robustness suite)
- Pen bar overlapping the side panel on iPad (WebKit) while Ask AI widened; pen bar shown above the
  full-screen panel; pen bar now also keeps a strip beside the page free so it never covers text.
- iPad mini portrait and Galaxy S24 landscape: the handwriting area was partly off-screen; small
  landscape screens now use the full panel and a full-screen writing area.
- Full-screen writing area appeared under the toolbar (a stacking-context mistake).
- Notes: tools and export buttons could be squeezed or scrolled away on phones; on tall phones the
  editor was only one line high — now at least three lines.
- Quotes in answer cards were cut mid-line; very long web addresses in an answer widened the panel.
- Scanner "Try again" covered on short screens; favourite star overlapping titles on small phones;
  pen-bar grip and fold buttons too small to tap (now 36 px).
- Compare bar too wide beside the pen bar on mid-size tablets; tablet toolbar labels now shown from 900 px.

Performance
- Glass blur reduced from 18 px with saturation to 12 px; one page re-layout instead of two when Ask AI
  opens; "automatic" effects now also switch to solid surfaces when the device cannot keep about 45
  frames per second while idle.

### Developer
- New suites: device sweep over 28 profiles (`e2e-sweep.cjs`, `run-sweep.sh`), upgrade matrix from
  v1.6.0/1.7.0/1.8.0/1.8.2 (`e2e-upgrade-matrix.cjs`), update scenarios, robustness, AI robustness
  (simulated AI), malformed and hostile documents, interface speed (`perf-ui.cjs`).
- `tests/run-parallel.sh`: the whole regression in parallel lanes, each with its own app server,
  mock Claude API and empty storage (`tests/run-local-port.sh`); compatibility, security and API-smoke
  suites afterwards.

## v1.8.2 — Updates also reach Telegram / Facebook / Instagram built-in browsers

No storage migration; as in 1.8.1 only the app's own program files are refreshed.

### The problem in v1.8.1
Links opened inside Telegram (and Facebook, Messenger, Instagram, LINE…) load in that app's built-in
browser. On iPhone these have no service worker, and 1.8.1's repair only ran through the service
worker, so a built-in browser that had cached the old JavaScript (kept 7 days under v1.8.0's
settings) still loaded mixed versions: the app never started and the password form only reloaded
the page.

### What changed (assets/js/update.js)
- The repair works with or without a service worker: it fetches every program file again into the
  browser's own cache and reloads (at most twice in 2 minutes; afterwards a "Try again" message).
- On the first start of each new version, every program file — also those loaded only later
  (scanner, Google Drive, Word/Excel import) — is re-checked with the server in the background.
- The reload limit is reset once the app has started, so two updates in a row are both applied.
- In a chat/social app's built-in browser, a short notice explains that documents saved in
  Safari/Chrome are not visible there and how to open the app in Safari/Chrome (Android: one button).

### Tested (local copy of the site)
In-app browser without service worker (Telegram iPhone user agent): 1.6.0 → 1.8.0 → 1.8.1 (both
broken, reproduced) → 1.8.2 (repaired by itself, sign-in and encrypted document OK) → 1.8.3 (clean);
1.6.0 → 1.8.2 directly. Normal Chrome with service worker: 1.6.0 → 1.8.0 → 1.8.1 → 1.8.2 (applied on
the lock screen) → 1.8.3 while unlocked (bar, applied after locking) → restart; 1.6.0 → 1.8.2.
IndexedDB identical throughout. Not tested inside the real Telegram app or on physical phones.
## v1.8.1 — Automatic, safe updates (fixes v1.8.0 not opening in normal Chrome)

No storage migration: IndexedDB (encrypted documents, notes, conversations), settings, sign-in and
the server configuration are not read or changed by the update. Only the app's own static-file caches
("mas-…" in Cache Storage) are replaced.

### The problem in v1.8.0
After upgrading from v1.6, the app stayed on a blank start screen in normal Chrome but worked in
Incognito. Console: `The requested module './gestures.js' does not provide an export named 'selectLines'`.
- JavaScript files were sent with `Cache-Control: max-age=604800`, and the modules are imported without
  a version in their address, so the browser kept v1.6's `gestures.js` for up to 7 days.
- The new service worker filled its cache with `cache.addAll()`, which goes through that HTTP cache, so
  the old `gestures.js` was stored inside the *v1.8.0* cache and then served "cache-first" for good.
- Incognito has an empty HTTP cache, which is why it worked there.

### What changed
- `sw.js`: every file of a new version is downloaded straight from the server (unique query string +
  `cache: 'reload'`), files are served only from the current version's cache, and only `mas-` caches
  are ever deleted. A new version no longer takes over by itself (`skipWaiting`) while a page is open;
  the page decides when (below).
- New `assets/js/update.js` (loaded before the app): registers the service worker with
  `updateViaCache: 'none'`, checks for a new version on every start, every time the app comes back to
  the screen and every 30 minutes, and
  - if the app could not start because of mixed old/new files: repairs itself (new version, or app
    caches deleted and files fetched again) and reloads — at most 2 automatic reloads in 2 minutes;
  - on the lock / sign-in screen: applies the new version at once;
  - while unlocked and in use: never reloads; shows "a new version is ready — tap to update" and applies
    it the next time the app locks.
- `.htaccess`: `.js`/`.css` are now `Cache-Control: no-cache` (re-checked each time, a 304 when
  unchanged); fonts and images keep 7 days.
- `app.js`: service-worker registration moved to `update.js`; reports when it started and whether it is
  locked (`window.__masApp`).

### Tested (local copy of the site, real Chrome profile with populated storage)
1.6.0 → 1.8.0 (bug reproduced) → 1.8.1 (repaired itself after one failed start, about 1.5 s) →
simulated 1.8.2 while unlocked (bar shown, no reload; applied after locking) → Chrome restart; and
1.6.0 → 1.8.1 directly. IndexedDB contents identical before and after every upgrade; the existing
password still unlocks the vault and the stored document decrypts byte-for-byte. Not tested on a
physical iPhone, iPad or Android device.
## v1.8.0 — Ask AI: conversation panel and handwritten questions

Not deployed: the live site is not touched until you approve. No storage migration — documents,
notes, annotations, comparisons and backups made with v1.5 – v1.7 open unchanged; the saved state
only gains optional fields. Nothing in this release was tried with a physical pen or with the real
Claude API: in particular, **how well Claude reads real Khmer handwriting has not been measured**.
See docs/ASK-AI-CHECKLIST.md.

### សួរ AI (Ask AI) — a third tab in the side panel
- A conversation inside the app: ask in Khmer or English, get a short formal-Khmer answer, ask
  follow-up questions, start a new conversation, copy an answer, add it to the meeting notes.
- Opens from the home screen (**សួរ AI** button) with no document, from the panel tab, and from
  **សួរបន្ត** under every answer card and comparison card. No extra toolbar button.
- Three scopes, always visible: **ខ្លឹមសារដែលបានជ្រើសរើស** (the marked passage, or passages A and B of
  a comparison — asked about again and again without marking them again), **ឯកសារបច្ចុប្បន្ន** (the
  open document) and **សំណួរទូទៅ** (nothing from the document is sent — enforced on the server too).
- Whole-document questions: the device finds the relevant paragraphs with the existing local index
  and sends only those (at most 8, plus the list of headings) — never the whole document.
- References are buttons that jump to the page and highlight the paragraph. Only paragraphs that
  were really sent can become a reference; a number the AI makes up is dropped.
- Information that is not in the document is put in a separate paragraph headed
  **ចំណេះដឹងទូទៅ (មិនមែនពីឯកសារ)**; the instructions forbid presenting an uncertain legal reading as fact.
- Quick actions: **សង្ខេប · ពន្យល់បន្ថែម · ប្រៀបធៀប · ផ្តល់ឧទាហរណ៍ · រៀបចំចម្លើយសម្រាប់អង្គប្រជុំ**.

### Handwritten questions
- Two input modes: **វាយអក្សរ** and **សរសេរដោយដៃ**. The writing area uses the v1.7 ink engine
  (pressure, smoothing, palm rejection, pen pre-empting a resting hand), with guide lines, undo,
  redo, eraser, clear, a drag handle to resize, automatic growth when the writing nears the bottom,
  and a full-screen writing mode.
- Nothing is sent while writing, erasing or editing. Two buttons decide:
  **ផ្ញើសំណួរ** — the handwriting is read and answered in **one** request; the answer starts with what
  was read (**អានបាន៖ …**), shown under the handwriting with a notice when a word was unclear.
  **បម្លែងជាអក្សរ** — one small reading request turns it into text in the typing box, unclear words
  marked `[?]`, to correct before sending.
- The reading instructions forbid guessing: unclear words are marked, unreadable writing is
  reported (“please write again or type”) and nothing is invented. The ink stays for another try.
- On-device recognition is used only if the browser reports a Khmer handwriting recogniser
  (none is expected on today's tablets; see the testing report). Otherwise the existing Claude
  vision API reads the image.
- A handwritten question about the whole document needs its text to search the document, so it is
  read first (two requests instead of one).

### Saving
- Document conversations are saved with the document; general conversations are saved separately
  in the same encrypted store and are part of the backup file. Reopening costs nothing.
- Only a small thumbnail of a handwritten question is stored, with the text that was read.
- Conversation list, export as text, delete with confirmation. An answer stopped half-way is kept.

### Layout
- Tablets: document left, conversation right (the existing adjustable split and full-panel button).
- Phones: the conversation takes the whole screen while its tab is open; tapping a reference or
  another tab returns to the document.

### Server
- New `public/api/chat.php` (same pipeline as answers: sign-in, CSRF, rate limit, budgets,
  duplicate guard, streaming, metadata-only log) and `public/api/handwriting.php`.
- History is bounded on both sides (the device sends at most the last 8 turns, shortened; the
  server caps it again). The system prompt is cached. No new setting; the API key stays in
  `app/config.php`.

### Fixed while testing
- An answer cut short with Stop was shown but not saved.
- The conversation was unusable in the half-height phone panel (now full screen on phones).
- Declining the consent prompt for a handwritten document question lost the handwriting.

## v1.7.0 — Precision stylus and handwriting

Not deployed: the live site stays on v1.6.0 until you approve. No storage migration — documents,
notes, annotations, comparisons and backups made with v1.5 / v1.6 open unchanged (checked against
the released v1.6.0 package in both directions). Nothing in this release was tried with a physical
pen; see docs/STYLUS-CHECKLIST.md.

### Handwriting engine (new `ink.js`, rewritten `input.js`)
- Every input sample is used (coalesced events) and strokes are drawn as curves that pass through
  the samples: no corners on fast strokes, no missing pieces, nothing pulled out of shape.
- Ink appears on the event that brings it; only the new piece is drawn. Finishing a stroke no longer
  redraws the page (cached handwriting layer); the highlighter no longer redraws the page per frame.
- Full-resolution ink on 2.25×–3× screens, lowered automatically on devices that cannot keep up.
- Pressure-sensitive line where the pen reports pressure; writing speed is used where it does not.
  Optional tilt. Predicted pen-tip points where the browser offers them (never stored).
- Light optional smoothing for handwriting only (0–50 %, Balanced 12 %); AI-Pen marks are passed
  to recognition exactly as drawn.

### Note Pen
- Three pens: **ទន់** (pressure), **ប៊ិក** (ballpoint, even), **ស្លាប** (fountain, thick and thin).
- Highlighter, colours, thickness slider, three **favourite pens** (hold to store, tap to use).
- Eraser works while it moves; **stroke eraser** and **precise eraser** (cuts a stroke); one drag is
  one undo step. Undo in Note Pen mode now undoes handwriting.
- Stylus eraser end and side button erase where the browser reports them (option to switch the
  side button off); a ring shows the pen tip while hovering.

### Palm rejection
- A contact while the stylus writes or hovers is ignored: no ink, no scrolling, no zoom.
- The pen takes over from a hand that landed first; ink a finger left just before the pen arrived
  is taken back (and leaves no undo step).
- Broad contacts are ignored while a stylus is in use; a finger must really move before the page
  scrolls. After stylus use fingers scroll and zoom immediately and draw again after a short pause
  (1 / 2.5 / 6 s for low / normal / high) — never switched off permanently.
- Automatic / Finger drawing / Stylus only are kept.

### AI Pen and Compare
- Recognises unfinished circles, circles in several strokes, flat loops round one line, brackets,
  slanted and curved underlines; selections snap to whole Khmer words and syllables.
  Corpus accuracy 86.8 % → 97.3 % (docs/GESTURE-ACCURACY.md).
- **Uncertain selections are shown first** — highlighted, with សួរ AI / ពង្រីក / បង្រួម / បោះបង់ —
  and nothing is sent until confirmed. A finger mark while a stylus is in use always asks first.
- Compare mode uses the same engine: a palm cannot become passage B; A and B stay aligned through
  zoom and page changes; still exactly one request per comparison.

### Floating pen toolbar and pen settings
- Movable, foldable toolbar: ប៊ិច AI · ប្រៀបធៀប · កត់ត្រា · បន្លិច · លុប · ត្រឡប់ · អូស. Sits on the
  side of the writing hand, remembers its place, fades while a stroke is drawn, can be switched off.
  On phones it starts folded. The main toolbar is unchanged.
- ⚙ → **ការកំណត់ប៊ិច**: presets **លឿន / មានតុល្យភាព / ច្បាស់លាស់** (Balanced is the default), input mode,
  palm rejection, pressure, smoothing, thickness, colour, wait after a mark, writing hand, toolbar,
  advanced options, a list of what the device actually reports, and a **practice area** that needs
  no document and never calls the AI. Preferences are stored on the device.

### Changed behaviour to be aware of
- After stylus use a finger draws again after 2.5 s (was 0.6 s).
- A mark that finds no text on a text page now asks before sending the image of that area.
- The Undo button in Note Pen mode undoes handwriting (it used to remove the last AI answer).

## v1.6.0 — Compare two passages (ប្រៀបធៀប) and a real table of contents

Nothing stored by v1.5 is migrated or rewritten: saved documents, encrypted storage, notes,
annotations, settings and sign-in work as before. The saved state only gains two optional
fields (`comparisons`, `tocEdits`); the backup format is unchanged.

### Compare mode
- New fourth mode **ប្រៀបធៀប** next to AI Pen, Note Pen and Scroll (those three are unchanged).
- Mark the first passage (circle, underline or vertical line; finger or S Pen): it turns **blue,
  labelled A**. Nothing is sent. The bar asks for the second passage; it turns **red, labelled B**.
  Only then is **one combined request** sent (`api/compare.php`) — never one per passage.
- Progress bar: ជ្រើសរើសខ្លឹមសារ A → ជ្រើសរើសខ្លឹមសារ B → កំពុងប្រៀបធៀប → ប្រៀបធៀបរួចរាល់.
- A and B can be on the same page or on different pages. A survives scrolling, zooming,
  searching and jumping through the table of contents.
- Each passage shows its page, article number and section title; tapping A or B (in the bar or
  on the answer card) returns to it. Either passage can be replaced on its own (**ប្តូរ**).
  **ចាប់ផ្តើមឡើងវិញ**, **ប្រៀបធៀបថ្មី**, **បោះបង់** and Undo are always available.
- Works on text PDFs, Word documents, scanned documents and photos. For scanned pages only the
  two marked regions are sent as small images; for text pages only the two passages and a short
  context. The document itself is never sent.
- Answer in Khmer with fixed sections: សេចក្តីសង្ខេបនៃខ្លឹមសារ A · សេចក្តីសង្ខេបនៃខ្លឹមសារ B ·
  ចំណុចដូចគ្នា · ចំណុចខុសគ្នា · សេចក្តីពន្យល់រួម · ចំណុចសម្រាប់លើកឡើងក្នុងអង្គប្រជុំ, with a
  comparison table when it helps, both sources, and **ពន្យល់បន្ថែម**. The prompt forbids
  invented similarities, differences or provisions and tells the model to say so when the two
  passages are not comparable.
- Comparisons are saved with the document in the encrypted library and reopen without any AI
  request, including the A/B highlights. They can be added to the meeting notes and copied.
- Duplicate protection: the same pair never triggers a second request; a failed or offline
  comparison keeps both selections and can be retried.
- Each side records which document it came from, so comparing passages from two documents can be
  added later without changing the saved format.

### Table of contents (មាតិកា)
- New local heading detector (`outline.js`). It scores every line on numbering (១. / ១.១. /
  ២.១.១., 1. / 1.1., I. II., ក. ខ. គ., A. B., ជំពូក / ផ្នែក / មាត្រា), font size, bold, underline,
  different font, spacing, indentation, centring, Word heading styles, numbering sequences and
  parent/child consistency — not on a list of known titles. Numbered lists, bullets, table cells,
  letterheads, mottos, dates, reference numbers, page numbers and repeated headers/footers are
  rejected. Wrapped headings are merged. PDF bookmarks are used when the file has them.
- Hierarchical panel: document title, prominent main headings, indented sub-headings,
  expand / collapse per section and for all, right-aligned page numbers, long Khmer titles wrap
  instead of being cut, the current section is highlighted while scrolling, search inside the
  contents, tap to jump to the exact line (briefly highlighted), Back still works.
- Corrections: ✎ lets you rename, hide or change the level of a heading; saved with the document.
- Scanned documents: the panel says plainly that headings cannot be detected, and offers the
  existing consent-based AI reading. AI-suggested headings are validated and labelled **AI**.
- Detection is local and free: no AI request, ~50 ms for a 219-page law after indexing.

### Fixes found while testing
- The Back button was hidden behind the open contents drawer on tablets.
- Word table cells in bold were taken for headings.
- Four mode buttons now fit on every screen size without cut-off Khmer labels.

## v1.5.0 — Meeting readiness: private library, no data loss, audit
Backups of v1.4.0 are unchanged: git tag `v1.4.0`, `dist/archive/pdf-meeting-assistant-v1.4.0.zip`, `dist/archive/meeting-assistant-preview-v1.4.html`.

**Private document library — ឯកសាររបស់ខ្ញុំ (new home screen)**
- Documents (PDF, Word, photos) and scans are saved **on the device**, after one explicit permission tap, and reopen later without uploading again: original file, name, handwritten annotations, AI summaries/explanations, bookmarks, search/visit history, last page, zoom and reading position. AI readings of scanned pages (paid) are kept too.
- Recently opened first; search by name; rename; folders; ★ important; created / modified dates; export (original file, or a PDF for scans); delete with confirmation; "continue at page N".
- **Encryption:** AES-256-GCM in IndexedDB; random data key wrapped with a key derived from the app password (PBKDF2-SHA-256, 600,000 rounds). File names, text and notes are all encrypted; tampered data is detected. Nothing is uploaded; nothing new is stored on the server.
- **Autosave** with a visible state: ⟳ កំពុងរក្សាទុក… / ✓ បានរក្សាទុក / ⚠ រក្សាទុកមិនបាន. "Saved" is shown only after the storage transaction has committed. A failed save (e.g. storage full) stays red, says why in Khmer, keeps the work on screen and retries automatically; tapping retries at once. Saves are atomic — an interrupted save never leaves a half-written document. Pending work is written immediately when the app goes to the background or closes.
- **Backup / restore:** one encrypted `.masbackup` file; restore on the same or another device (re-encrypted for that device). If the browser has cleared its storage, the home screen says so and offers restore instead of silently showing an empty list.
- Opening a file that is already in the library opens the saved copy (no duplicates). Opening another document never discards a saved one, and needs no confirmation.
- **Meeting notes** are now stored in the encrypted library (previously: this session only, or unencrypted if "save on device" was chosen — such notes are migrated and the plain copy removed).
- **Bookmarks** (🔖 in the outline tab).

**Sign-in, locking, offline**
- Locking (inactivity or manual) first writes everything, then drops the key from memory; unlocking restores the exact state. The long-lock clean-up no longer discards typed notes. A scan in progress survives a lock.
- **Offline start:** the installed app opens without internet and the password unlocks the saved documents on the device (5 wrong tries → growing delay). AI stays off until a normal online sign-in — the server session is never faked.
- **Password change in the app** (⚙), minimum 10 characters, current password required, other devices signed out; the saved documents are re-protected with the new password first and rolled back if the server refuses. New endpoints `api/change-password.php`, `api/verify-password.php`.
- Signing out no longer deletes saved documents (it locks them); unsaved notes are never discarded without asking.

**Live AI readiness**
- ⚙ → **សាកល្បងការភ្ជាប់ AI** (`api/selftest.php`): one tiny real request showing the model that answered, time, tokens and cost — for verifying the production key on the server. `tools/verify-live.sh` checks a deployed site end to end (headers, HTTPS, camera policy, PWA, protected folders, sign-in, real Claude answer, streaming).
- No simulated answers exist in the production app; no other AI provider is contacted.

**Interface (audit of every screen on 7 device profiles)**
- The three modes are always labelled and colour-coded: **ប៊ិច AI** (navy), **ប៊ិចកត់ត្រា** (teal), **អូសទំព័រ** (grey). On phones and portrait tablets they have their own full-width row; the document border shows the active colour.
- Home button (house) replaces "new document"; on phones Upload moves to the home screen. The toolbar shows only what applies (no dead buttons on the home screen).
- Fixed: a finger that starts **outside a page** (grey margin, below the last page) was ignored while finger drawing was on — it now scrolls / pinch-zooms. Document menu and dialogs scroll on small screens. Toolbar overlap on landscape tablets. Toasts can be tapped away. Preview notice fits phone landscape.
- Idle detection now also counts typing with on-screen keyboards and touch.

**PWA**
- Service worker precaches the whole app shell including the Word/HEIC libraries, so saved documents of every type open offline; navigation falls back to the cached shell after 4 s on weak Wi-Fi. iPad splash screens (portrait + landscape) added. In-app Khmer install instructions for Chrome, Samsung Internet and iPad/iPhone.

**Tests** — new: encrypted vault (11, Chromium + WebKit), 20-step meeting simulation with data-safety cases (23), endurance run with memory/storage checks, 10 more security checks; all v1.0–v1.4 suites re-run.

## v1.4.0 — Built-in document scanner (ស្កេនឯកសារ)
Backups of v1.3.0 are kept unchanged: git tag `v1.3.0`, `dist/archive/pdf-meeting-assistant-v1.3.0.zip`, `dist/archive/meeting-assistant-preview-v1.3.html` (the v1.3 preview link keeps working). The Dneth Apartment website was not accessed or modified (its code is not available to this project); the scanner was written for this app.

**Scanner**
- New toolbar button **ស្កេនឯកសារ** (and a large button on the empty screen), separate from **បញ្ចូលឯកសារ** (upload). It opens the **live rear camera** inside the app (`facingMode: environment`, up to 4K), with the browser's permission prompt; no gallery or Google Photos.
- **Samsung / multi-lens phones:** if the browser hands over the ultra-wide or telephoto lens, the app switches to the main rear camera ("camera2 0"); a lens-switch button appears when several rear cameras exist. Continuous autofocus is requested where supported. **Flashlight** button when the camera offers a torch.
- **Live edge detection** outlines the page in blue while aiming; full-resolution still photo via `ImageCapture.takePhoto()` where available (Android Chrome), otherwise the video frame.
- **Automatic crop + perspective correction** (homography), which also straightens tilted pages. If no page edges are visible, the whole photo is kept and the **text lines are straightened** (skew estimate ±12°).
- **Four modes:** ពណ៌ច្បាស់ (enhanced colour — shadows and uneven light removed, white paper, crisper ink, stamps and signatures keep their colour; default), ពណ៌ដើម (original colour), ប្រផេះ (grayscale), ស-ខ្មៅ (adaptive black & white). Pages are kept at up to 2600 px on the long side so small Khmer text stays legible. **រូបដើម** shows the original photo at any time.
- **Manual corners:** four large handles with a magnifier under the finger; "Automatic" and "Whole photo" shortcuts. **Rotate**, **Retake**, **Keep · scan next page**, **Keep · open**.
- **Multi-page:** scan pages one after another; review grid to reorder, edit, retake or delete single pages (with confirmation); add more pages later (Scan again while a scanned document is open → its pages are shown, new pages are added and the document reopens); **Save as PDF** (built on the device, no library or server).
- **Straight into the reader:** confirmed pages open immediately as a document — AI Pen (finger or S Pen), circle / underline / vertical line, AI summaries, Note Pen, meeting notes, zoom, page navigation, and the existing consent-based **AI reading** that makes scanned pages searchable. No saving and re-uploading.
- **Fallbacks:** if the live camera is unavailable (permission refused, no HTTPS, old browser, camera busy), a Khmer explanation is shown with **បើកកាមេរ៉ាទូរស័ព្ទ** (native camera, `capture="environment"`) and **ជ្រើសរូបថត** (choose existing photos, several at once — each is auto-cropped).
- **Camera shutdown:** the camera is switched off when leaving the camera screen, closing the scanner, the app going to the background (resumes when back), the screen locking, and on page exit.

**Privacy** — detection, cropping, perspective correction, enhancement and PDF creation run entirely on the device and use no Claude credit. Nothing is sent while scanning; only a passage the user marks (and the existing consent-based AI reading) reaches Claude. Scanned pages are kept in memory only and are cleared with the document (new document, sign-out, lock wipe).

**Security** — `Permissions-Policy` changed from `camera=()` (camera blocked) to `camera=(self)` in both PHP and `.htaccess`: the camera is allowed for this site only, never for embedded third-party frames; microphone and location stay disabled. CSP adds `media-src 'self' blob:`. New security test for the policy.

**Layout fixes** — portrait tablets (Galaxy Tab, iPad mini) no longer overflow the toolbar (compact search and mode buttons); on phones the page counter moves out of the toolbar to make room for the Scan button (page numbers remain under each page).

## v1.3.0 — Android finger drawing, all document types, meeting notes, Note Pen
Backups of the previous release are kept unchanged: `dist/archive/pdf-meeting-assistant-v1.2.0.zip`, `dist/archive/meeting-assistant-preview-v1.2.html` and git tag `v1.2.0` (the v1.2 preview link also keeps working).

**1. Android finger drawing (critical fix)**
- Cause: in *Automatic* mode, finger drawing was only switched on for devices reporting a coarse pointer and a phone-sized screen, and it was switched off permanently after the S Pen had been used once. Samsung phones with S Pen support (which report a *fine* pointer), all tablets, and any device where the pen had touched the screen therefore only scrolled with a finger.
- New behaviour in **AI Pen** mode: one finger draws circles / underlines / vertical lines and the answer starts automatically; **two fingers** scroll and pinch-zoom; the S Pen draws as before. In **Scroll** mode fingers (and the pen) only navigate — no drawing, no AI.
- Palm rejection no longer relies on "a pen was seen once": touches are ignored only *while* the pen is on or hovering over the screen and for 0.6 s after it lifts, and large contact areas (> 64 px) are ignored for 10 s after pen use. After that, one finger draws again.
- New setting **Finger input**: *Automatic* (default, as above) · *Finger drawing* (finger always draws) · *Stylus only* (finger always scrolls; only the pen draws). Old settings are migrated automatically.

**2. Universal documents** (everything is converted on the device — no conversion website or extra service)
- **Word .docx** (rendered with docx-preview: headings, bold/italic, tables, lists, images, Khmer fonts mapped to installed / bundled Khmer fonts), **.doc** (Word 97–2003, text only), **ODT**, **RTF**, **TXT** (UTF-8 / UTF-16), **PDF**, **JPEG/PNG/WebP**, **HEIC/HEIF** (iPhone photos; libheif WebAssembly in an isolated worker), and **several photos arranged into one document** (reorder, rotate, remove before opening). EXIF orientation is respected.
- File type is detected from the file contents, not only the name. One unified viewer: AI Pen, Note Pen, keyword + AI search, outline (មាតិកា), navigation, zoom and Khmer UI work for every type.
- Text documents send only the selected text to Claude (no images). Photos behave like scanned pages: the circled region is sent as an image; optional AI reading (with consent and cost estimate) makes photo pages searchable.
- **Google Docs**: in Google Docs choose *File → Download → Microsoft Word (.docx)* or *PDF* and open the file (no public sharing needed). An in-app Google Drive picker (scope `drive.file`, only the chosen file, token revoked after use) is included but only appears when Google OAuth credentials are configured in `app/config.php`.

**3. Meeting notes (កំណត់ត្រាកិច្ចប្រជុំ)**
- Notes tab next to the AI answers: Khmer/English typing, paragraphs, bullets, numbering, **B**/*I*/<u>U</u>, undo/redo.
- **Add to notes** button on each AI answer (adds the passage, the answer and a page / article reference). Pasted text is inserted as plain text.
- Autosaved only for the current browser session (cleared on sign-out); **saved permanently on the device only after an explicit permission dialog**, with a "remove from device" button.
- Export as **Word (.docx)** (Khmer font *Khmer OS Siemreap*, bold/italic/underline, real Word lists) or **TXT** (UTF-8). Clear asks for confirmation.
- Typing notes never makes an AI request and never uses API credit.

**4. Note Pen (ប៊ិចកត់ត្រា)** — a third mode next to AI Pen and Scroll for free handwriting without AI: colours, three thicknesses, highlighter, eraser, undo/redo. Strokes are stored in page coordinates, so they stay in place when zooming, scrolling or rotating the device. Teal colour and toolbar state make the three modes easy to tell apart.

**5. Layout** — tablet: document + answers, document + notes, full-screen document, full-screen notes (expand button). Phones: Answers / Notes tabs in the collapsible bottom panel. The toolbar keeps the same number of buttons per screen size (phones hide zoom and "new document"; upload replaces the document).

**6. Security & privacy** — unchanged backend protections (password, CSRF, rate and spending limits, session expiry, metadata-only logs). Documents, annotations and notes stay on the device. The page Content-Security-Policy now allows inline *styles* (required to display Word formatting); scripts remain restricted to the app's own files. Google hosts are added to the policy only if Google Drive import is configured.

**Other**: PDF titles such as "untitled" or "Microsoft Word - …" are ignored in favour of the file name; service worker cache bumped to `mas-v1.3.0`.

## v1.2.0 — Intelligent document search and navigation
- **Automatic local indexing** in the background when a PDF is opened (slices of one page, yields to the reader; progress bar under the toolbar). 101 pages index in ~1–4 s on the test devices.
- **Table of contents (មាតិកា)** detected automatically: គន្ថី / ជំពូក / ផ្នែក / កថាភាគ / មាត្រា (and English Book/Chapter/Section/Article), plus visual headings (larger or centred short lines). Chapter titles on the following line are joined.
- **Local keyword search (on device, no network)**: exact phrases ignoring Khmer spacing; Khmer ↔ Arabic digits; ្ដ/្ត and ឲ្យ/ឱ្យ/អោយ variants; article numbers never match longer numbers (មាត្រា ៧៨ ≠ ៧៨០); all-words matching; and similarity search for natural-language questions (question words removed, character-trigram scoring).
- **AI search (Claude)**, only after per-document consent: Claude expands the query into Khmer synonyms and legal terms (only the query is sent), the search runs locally, then at most 12 short passages are re-ranked by Claude with a short cited answer. Claude can only cite the passage ids it was given; any other citation is removed, so page and article numbers always come from the document.
- **Instant navigation**: tap a result → jump to the page, passage highlighted in blue; AI Pen works on it as usual. **Back button** (↩ ត្រឡប់ទៅទំព័រ …) returns to the previous reading position.
- **សេចក្តីសង្ខេបឯកសារ**: consent dialog with cost estimate; sends a capped outline (headings + start of each article, ≤ 24,000 characters), never the PDF; the answer has a **ដែនកំណត់** section stating exactly what was analysed.
- **Scanned / garbled pages**: reported as not locally searchable; optional **AI reading** (consent + per-page cost estimate) transcribes them one page at a time so they become searchable; results labelled “អានដោយ AI”, highlights are approximate bands.
- **Session history** of searches and visited passages (including AI-pen selections); reopening a saved search shows the cached results without a new API call; cleared with the document.
- New endpoints `api/search-expand.php`, `api/search-rank.php`, `api/overview.php`, `api/transcribe.php` with the same auth, CSRF, rate-limit and budget protections; budget reserve now scales with request size.
- Fix: taps on buttons inside the document area (Back, empty-screen upload) were captured by the pen/scroll handler.
- Phones: the toolbar Zoom button moves into Settings (pinch-zoom remains) to make room for Search.

## v1.1.0 — iPhone / iOS Safari, finger drawing
## v1.0.0 — first release
