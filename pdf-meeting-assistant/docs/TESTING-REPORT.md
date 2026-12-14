# Testing report — v3.0.0 release candidate (latest section first; earlier versions below)

## v4.0.2: Chandy AI from any app (Android app only)

No physical phone. Emulators: Android 13, 14, 15, 16 ATD images (AOSP, rooted, software CPU, no KVM). Real Google
app APKs were taken from Google's Android 16 Play image and installed on the Android 16 ATD image. Full matrix and
explanations: `docs/V4.0.2-UNIVERSAL-COMPATIBILITY.md` §6–7.

| Check | 13 | 14 | 15 | 16 |
|---|---|---|---|---|
| Install 4.0.2 over 4.0.1 (same key), data kept | PASS | PASS | PASS | PASS |
| Resolves: PROCESS_TEXT, SEND text, SEND image → assistant; SEND/SEND_MULTIPLE/VIEW PDF, VIEW .docx → app | PASS | PASS | PASS | PASS |
| Not claimed: VIEW video, VIEW html, SEND_MULTIPLE images | PASS | PASS | PASS | PASS |
| Tile service registered + BIND_QUICK_SETTINGS_TILE; FGS media-projection permission (14+) | PASS | PASS | PASS | PASS |
| No overlay / accessibility / QUERY_ALL_PACKAGES / clipboard permission | PASS | PASS | PASS | PASS |
| Host with Gmail / SEND / PROCESS_TEXT queries sees Ask Chandy AI | PASS | PASS | PASS | PASS |
| … real selection menu shows Ask Chandy AI | PASS | not captured¹ | PASS | PASS |
| Host with no queries / browser-only queries: not visible (expected; Android rule) | confirmed | confirmed | confirmed | confirmed |

¹ On the Android 14 run the long-press did not open the menu within 3 tries. Visibility, which decides the menu, passed.

**Android 16 only:**
- Share sheet (AOSP IntentResolver) lists "ChandyDocument — Chandy AI". Tapping it starts AssistantActivity on top
  of the sharing app's task (Back returns there).
- Sharing does not grant visibility to a no-queries app (re-queried: 0; system log `AppsFilter … BLOCKED`).
- Capture: tile path → Android consent dialog ("Start recording or casting?") → Start now → projection and
  1080×2400 virtual display created → no frame → clean stop after 4 s.
  - The emulator produces no frames for anyone (`screencap` all black, `screenrecord` 0 bytes), so the picture,
    crop and OCR steps are **not verified**.
  - The first version polled 15 × 150 ms. It was changed to Android's frame callback with a 4 s limit and a
    content-free failure log.
- Real Google apps (from the Play image), installed, then Android's own visibility table read:
  - **Visible:** Gmail, Drive, Photos, Maps, YouTube; Chrome and the Google app (both hold QUERY_ALL_PACKAGES).
  - **Not visible:** Google Messages, Calendar, Contacts, Clock, Gboard, Markup. Share and the tile are the routes
    there.
  - Chrome's own menu was not observed: Chrome cannot render on this emulator.
- Not testable: the assistant screen. The system WebView aborts (SIGTRAP) on this CPU in every app, including
  Google's shell. Samsung One UI and non-Google third-party apps: not available here.

**Build:** assembleRelease, lintRelease (0 warnings after removing three obsolete SDK checks), ProtocolTest 11/11.
`check-apk-visibility.sh`: 10/10 OK on 4.0.2; on 4.0.1 it fails the tile and capture lines, as expected.

**Test-script corrections (justified, none weakens a check):**
- The multi-image Share check expected something the app never claimed. It was replaced by "multiple documents →
  import" plus "multiple images → not claimed".
- The FGS media-projection permission check now applies only on API 34+, because that permission does not exist
  on Android 13.
- The first Android 15 run failed at install because the package manager was not ready yet. It was rerun after
  waiting for `pm`, and the script now prints the install error.

## v4.0.1: Ask Chandy AI missing in Gmail (Android app only)

**Real device (owner, Samsung, v4.0.0):** Gmail → select → ⋮ showed "Manage apps" and "Ask Claude"; Ask Chandy AI was
missing, also from Manage apps. **v4.0.1 has not yet been tested on the Samsung.**

**Emulator (Android 16, software CPU; not Samsung One UI):** Gmail's APK was taken from Google's Android 16 Play image.
Tests ran on the Android 16 ATD image with Gmail installed, plus a probe app with exactly Gmail's `<queries>`
(`android/tools/visibility-probe/`). Android's visibility table shows the probe and Gmail see the same apps.

| Check | v4.0.0 | v4.0.1 |
|---|---|---|
| Release APK manifest: exported AssistantActivity, PROCESS_TEXT + DEFAULT + text/plain | PASS | PASS |
| Package manager (shell) resolves ChandyDocument for PROCESS_TEXT | PASS | PASS |
| Gmail can see ChandyDocument (`dumpsys package queries`) | **FAIL (not visible)** | **PASS** |
| Probe `queryIntentActivities(PROCESS_TEXT)` | 0 | 1 ("Ask Chandy AI") |
| Probe TextView selection menu after long-press | Copy, Share, Select all | Copy, Share, Select all, **Ask Chandy AI** |
| Install over v4.0.0 without uninstall (same key), data kept | — | PASS |
| `android/tools/check-apk-visibility.sh` | FAIL (as expected) | PASS |
| assembleRelease, lintRelease + lintDebug (0 issues), ProtocolTest 9/9, `apksigner` same signer | — | PASS |

**Not testable here:** opening the assistant screen. The emulator's system WebView aborts (SIGTRAP) in every app,
including Google's own WebView shell, so the cause is the emulator, not ChandyDocument. The website and assistant
are unchanged from v4.0.0. Also not tested: "Open in ChandyDocument" with a real file. The code path is the same
as Share.

**Owner to confirm on the Samsung:** after installing v4.0.1 and force-stopping Gmail, Ask Chandy AI appears under ⋮
in Gmail, then tapping it opens the assistant.

## v4.0.0: Chandy AI Anywhere and the Android app

**Simulated and real-device tests are kept apart here.** No Android emulator could run in the build environment (no
hardware virtualisation) and no physical device was available. **No test in this section was performed on a
Samsung phone, tablet or any Android device.** The website part ran in Chromium with a stand-in for the app bridge
that sends the same messages as the real app.

### Done (simulated / build-time)

| Test | Result |
|---|---|
| `tests/e2e-assistant.cjs` (Chromium, Galaxy S9+ profile, simulated bridge, mock Claude API) | **13/13** |
| — signed in on the full site, then "Ask Chandy AI": window open with **0** password prompts; text shown as text (HTML payload not run) | PASS |
| — opening the window sends **0** AI requests | PASS |
| — Explain: request framed `<origin>other_app</origin>` + `<selected_text>`; injected `</selected_text>` neutralised; no library content | PASS |
| — Khmer follow-up: earlier turns + selection resent | PASS |
| — "Also search my library": excerpt with title added; RESTRICTED document never sent | PASS |
| — new text pushed while open: mode back to "selected text only", conversation reset | PASS |
| — 10,000-char selection → 4 passages ≤ 2,900; 30,000 → capped at 8 | PASS |
| — read aloud via the bridge (km voice); voice input fills the box | PASS (bridge messages only; real engines not tested) |
| — save to "ច្បាប់ និងបទប្បញ្ញត្តិ" as an encrypted library document with passage, questions, answers, date, source app | PASS |
| — close → app told to close; lock → answers dropped, window hidden; `chat.php` without a session refused (403) | PASS |
| — browser fallback `#t=` text used and removed from the address bar | PASS |
| — layouts 360×740, 740×360, 360×380 (split-screen half), 1280×800: no sideways scroll, question box on screen | PASS |
| Targeted regression (`tests/run.mjs`, Chromium): assistant, chat, launch, speak, docmgmt, one-login and their dependants | **18/18 suites** |
| `tests/security.sh` | **90/90** |
| Android: compile (AGP 8.11.1, compileSdk/targetSdk 36, minSdk 26), lint debug + release | **0 warnings, 0 errors** |
| Android: `ProtocolTest` JVM unit tests (origin lock, own-site navigation, message whitelist, text bounds, tokens, file names, versionCode, speech rate) | **9/9** |
| Release APK: `apksigner verify` (v2 signature, 1 signer, SHA-256 51:AA:82:…:19:33); `aapt2` badging: app ID, versionCode 40000, permissions INTERNET/CAMERA/RECORD_AUDIO/MODIFY_AUDIO_SETTINGS | PASS |
| Release APK unpacked and scanned for API-key patterns and the keystore password | none found |

### Owner's 18 test points

| # | Point | Status |
|---|---|---|
| 1 | Install APK | **Not tested on a device** (APK built and verified only) |
| 2 | Sign in once | Simulated: PASS (shared session, 0 prompts). Device: not tested |
| 3 | Library loads in the app | Device: not tested (same website as the passing web suites) |
| 4 | Select text in another app | **Not tested** (needs a device) |
| 5 | "Ask Chandy AI" appears | **Not tested** (manifest filter verified with `aapt2`) |
| 6 | Correct text received | Simulated: PASS. Device: not tested |
| 7 | Compact assistant opens | Simulated layout: PASS. Native window: not tested |
| 8 | Khmer custom question | Simulated: PASS |
| 9 | Streamed answer | Simulated: PASS (mock API) |
| 10 | Follow-ups | Simulated: PASS |
| 11 | Close and return to the reading app | Simulated message: PASS. Return to app: not tested |
| 12 | Save to library | Simulated: PASS |
| 13 | Saved item on another device | Covered by the central-library suites (one-login, sync); not re-run with the assistant on two devices |
| 14 | Screenshot OCR | Crop + OCR code path not run in this suite; OCR engine covered by earlier OCR suites. Device: not tested |
| 15 | Orientation, split screen | Simulated viewport sizes: PASS. Device rotation, split screen, Fold, DeX: not tested |
| 16 | Offline | Code path present (clear "offline" message); not run on a device |
| 17 | Unauthorised AI requests blocked | PASS (403 without a session) |
| 18 | Session preserved | Simulated: PASS. Across app restarts on a device: not tested |

The real-device checklist is in `docs/V4.0-ANDROID-INSTALL-AND-UPDATES.md` §5.

## v3.5.1: one login (targeted runs, Chromium only, emulated Desktop Chrome / iPhone 13, synthetic documents, local PHP server with the default configuration — no `stay_signed_in` line, like the live config)

`tests/e2e-one-login.cjs` 10/10 — every password request (sign-in screen shown, or a dialog with a password field) is
counted inside the page:

| Check | Result |
|---|---|
| New computer: one password entry; library, key and central library open; no other prompt | PASS: 1 entry, 0 password dialogs |
| New iPhone profile: one password entry, existing documents and folder appear | PASS: 1 entry, 0 dialogs; visible 1.1 s after opening (incl. typing) |
| No cloud marks or filter; chip shows only plain words | PASS: chip "Saved" |
| A document opens without a password | PASS |
| Refresh, close and reopen, and an ended server session (PHP session cookie removed) | PASS: 0 password entries |
| Short internet loss | PASS: still open, chip "Offline", then "Saved" |
| Document added on the computer appears on the iPhone | PASS: 2.4 s |
| Sign out | PASS: device key removed, refresh shows the sign-in screen, library API 401 |
| Sign in again | PASS: 1 entry, library back |
| Without signing in | PASS: library API 403, `storage/` 403, `app/` 403 |

Targeted suites after the change: **15/15 passed** — unit 156, sync-api 53, sync-engine 47, e2e-sync 12, e2e-sync-real
9, e2e-syncchip 7, e2e-autosync 12, e2e-one-login 10, e2e-central-legacy 13, security 90, e2e-bio 7 (earlier run),
plus e2e-docmgmt, e2e-knowledge, e2e-calendar-backup, e2e-vault-chromium. e2e-syncchip step 5 failed once in a
parallel run (timeout waiting for Settings after tapping the chip) and passed in the two runs after it, alone and in
the runner.

**Test changes (justified in comments):** e2e-syncchip and e2e-autosync expect the new chip words (the states checked
are unchanged); e2e-sync checks the remote flag instead of the removed cloud mark and uses "Keep all" from Settings;
security.sh expects the 90-day device cookie; e2e-central-legacy compares the server version with `app/bootstrap.php`
and re-links a stale vendor link left by an earlier run.

**Not done:** no WebKit run here (#77); no real-device test. The owner's devices confirm it after deployment.

## v3.5.0: one central library (targeted runs, Chromium only, emulated Desktop Chrome / iPhone 13 / iPad Pro 11, synthetic documents, local PHP server)

Final targeted run on 7 December 2026: **15/15 suites passed** — unit 156/156, sync-api 53/53, sync-engine 47/47,
e2e-sync 12/12, e2e-sync-real 9/9, e2e-syncchip 7/7, e2e-autosync 12/12, e2e-central-legacy 13/13 (re-run after the
fix below), e2e-central-scale 4/4, security 90/90, plus the dependent e2e-docmgmt 15/15, e2e-knowledge 15/15,
e2e-calendar-backup 4/4, e2e-vault-chromium 11/11 and api-smoke.

**The owner's 10 mandatory checks** (`tests/e2e-central-legacy.cjs`, independent browser profiles):

| # | Check | Result |
|---|---|---|
| 1 | 6 documents (PDF ×3, Word, photo, text) and a folder made by the **real v3.4.1 code** (commit 761bdfc, sync off) migrate | PASS: 6 found, 6 uploaded, 16 records + 6 pieces read back on the server, 0 missing |
| 2 | An empty profile (iPhone 13) signs in | PASS |
| 3 | Everything visible immediately | PASS: 1.3 s after opening the sign-in page, including typing; metadata only |
| 4 | SHA-256 identical | PASS: 6/6 identical to device A and to the original files |
| 5 | A new document appears by itself | PASS: 1.5 s, 1.5 s, 1.6 s |
| 6 | Folder create, rename and move across devices | PASS: folder B→A 1.7 s, folder rename A→B 2.2 s, document rename B→A 2.0 s, move arrived; simultaneous rename settles the same on both, the other title kept as a conflict |
| 7 | Annotations, calendar, notes (and task, draft) preserved | PASS: identical |
| 8 | Sign out and in restores the library | PASS: 9 documents back |
| 9 | Interrupted migration loses nothing | PASS: network cut after 3 pieces and tab closed; resumed and verified in 4.9 s; local copies unchanged |
| 10 | Unauthorised access refused | PASS: no session 403, forged device token 401, `storage/` 403, `app/` 403 |

Also checked: a third empty device changes nothing (server records 22 → 22); the server holds ciphertext only;
an idle open device made 15 revision checks in 30 s (≈ 2 s apart) and no full downloads.

**300 documents** (`tests/e2e-central-scale.cjs`, after the rate-limit change): import 3.6 s; all 300 on the server
8.4 s after the first file was picked; 717 requests, 0 refused (before the change: 59.7 s with 26 HTTP 429 refusals);
an empty iPad lists 300 in 1.8 s (metadata only); one list render 9 ms with 200 rows and "Show more"; rename A→B
2.6 / 1.6 / 1.6 s; annotation B→A 2.4 / 2.4 / 2.5 s; 1.4 MB on the server (database 244 KB).

**Bug found and fixed:** e2e-autosync step 9b failed in 2 of 3 runs. Sync read a document's details, then wrote them
back, and could overwrite a rename made in between (a lost update). Document details are now written one change at a
time (`vault.mutateDoc`), and sync defers its write if the details changed after it read them. After the fix: 3/3
runs passed, and the final run passed.

**Test changes (each justified in a comment):** `e2e-sync` 8b also accepts a removed device noticing its removal
through the 2-second check; `e2e-sync-real` simulates a pre-3.5 server with `central_library => false`; the
`sync-engine` fake vault gained `mutateDoc`; `e2e-central-legacy` finds the v3.4.1 code from the runner's snapshot
(its first final run could not start for that reason; no assertion changed).

**Not done:** no WebKit run (only Chromium is installed here; #77). No test on the real GoDaddy server or real
devices: request times there are longer (estimate 2–4 s per change). The owner's device check
(`docs/CENTRAL-LIBRARY-CHECK-KH.md`) confirms the live system after deployment.

## v3.4.3: cross-device sync fix (targeted runs, Chromium, emulated Desktop Chrome + iPhone 13, synthetic documents)

Ran 13 suites, all passing:

| Suite | Result |
|---|---|
| e2e-sync-real (new: two independent profiles, real document transfer) | 9/9 |
| e2e-autosync | 12/12 |
| e2e-syncchip | 7/7 |
| e2e-sync | 12/12 |
| sync-engine | 47/47 |
| sync-api | 50/50 |
| e2e-docmgmt | 15/15 |
| e2e-vault | 11/11 |
| e2e-knowledge | 15/15 |
| e2e-calendar-backup | 4/4 |
| unit | 156/156 |
| security | 90/90 |
| api-smoke | ok |

e2e-sync-real follows the owner's 10 steps:
1. Start with sync off, 6 files (3 PDF, Word, JPEG, text), a folder, an event, a task and a draft. The chip is not
   "synced".
2. Sync on → the connect offer → password once → local 6, cloud 6, waiting 0.
3. The server holds ciphertext only (23 files checked).
4. An empty iPhone profile signs in, and all documents, the folder, the event, the task and the draft appear by
   themselves.
5. The SHA-256 of all 6 files is identical after download and decryption.
6–7. A new document on the computer arrives on the iPhone.
8. A folder made on the iPhone arrives on the computer.
9. A move shows on both devices.
10. Sign out and back in on the iPhone; the library is restored (7 documents on both).

**Test changes, justified in comments:**
- e2e-syncchip and e2e-autosync now expect the honest wording (*Not syncing* while off, *Fully synced* instead of
  *Saved*) and the up/down states.
- e2e-syncchip now takes the one-tap envelope fix after the old pairing-code path, because that path stores no
  password-sealed key.

**Not verified:** the live site. It needs the deployment, `sync_enabled` on, and the owner's check on the real
Windows computer and iPhone (`docs/SYNC-CHECK-OWNER-KH.md`). No WebKit run was made locally.

## v3.4.2: stay signed in, everything syncs (targeted runs, Chromium, emulated devices, synthetic documents)

| Run | Result |
|---|---|
| `security` with 9 new checks: device cookie HttpOnly + SameSite=Strict, ~400 days; server stores only the token's SHA-256; a remembered device starts a session without the password and it works for API calls; invented and malformed tokens refused; token dead after signing out; `stay_signed_in = false` → no device cookie, lock back | 90/90 |
| `e2e-folder-sync` (rewritten for v3.4.2, 4 new steps): v3.4.1 device-only folder joins the synced folders; confidential document arrives on the second device with its label; server holds ciphertext only; browser reopened with only the device cookie → unlocked, no password; server sessions deleted mid-use → sync continues on both devices; sign out on B forgets B, A stays; "sign out everywhere" on A ends B, not A | 11/11 |
| `e2e-folders` and `e2e-folders-phone` (device-only step replaced: no device-only choice, migration, classification unchanged by a move) | 17/17 each |
| `e2e-autosync` (step 9b now checks that a restricted document reaches the other device, labelled restricted) | 12/12 |
| e2e-sync 12/12, sync-engine 47/47, sync-api 50/50, e2e-docmgmt 15/15 (Ask AI still asks for confidential, refuses restricted), e2e-knowledge 15/15, e2e-vault 11/11, e2e-calendar-backup 4/4, unit 156/156, api-smoke | all pass |

Tests changed because the owner changed the rule (7 December 2026): the v3.4.1 "device-only folder" step and the v3.3
"restricted stays on the device" step asserted the old behaviour; both now assert the new one. No check was removed
without a replacement.

Not tested: real Safari/WebKit (iPhone, iPad) cookie handling, which can differ (for example Safari's limits on
cookie lifetime for some sites); a real HTTPS host (`__Host-` cookie name). Both are on the after-update device
checklist.

## v3.4.1: library folders and news photographs (targeted runs, Chromium, synthetic documents and pictures, mock AI)

| Run | Result |
|---|---|
| New unit `foldercore.test.mjs` (folder tree from records and document paths, names, starter folders, suggestions by document type, misplaced detection) | 10/10 |
| New `e2e-folders` (computer): starter folders offered and created empty, nothing moved; folders and subfolders, breadcrumb, rename, colour and icon, move, favourite and pin, quick access, folder search, counts; multi-select move and copy; drag-and-drop onto a card and a breadcrumb; upload into the open folder; folder import keeping its structure; delete a folder with documents → recycle bin and restore into the folder; device-only folder makes documents confidential after confirmation; suggestions and misplaced check move nothing without confirmation; Knowledge Centre limited to a folder; calendar meeting folder (confirmed) with linked documents and *Open folder*; sort and list view kept after a reload | 17/17 |
| `e2e-folders-phone` (same steps, Galaxy S9+ size, dark scheme, long press instead of drag-and-drop) | 17/17 |
| New `e2e-folder-sync` (two emulated devices, Galaxy Tab + iPhone 13): server holds ciphertext only; synced folder arrives with colour and icon; device-only folder and its confidential document do not; field-by-field merge; subfolder from the other device; folder deleted on one device → documents in the bin on both, restore syncs back | 7/7 |
| New `news-images` (server, 76 checks): https only, IP literals, localhost and IPv6 refused; every resolved address must be public (private, loopback, link-local, metadata ranges refused); redirects re-checked, 4th refused; type/magic-byte mismatch, HTML posing as a picture, SVG, tiny and strip-shaped pictures, pixel-bomb header and truncated files refused; feed media, enclosure, thumbnail and `og:image` discovery; re-encoding drops metadata; cache, prune; `news_images = off`; image endpoint refuses unsigned requests and sends `nosniff` and a sandbox CSP | 76/76 |
| `news-pipeline` with new picture checks (credited, linked, stored locally; none from the paywalled source; no remote address stored; no picture sent to the AI) | 70/70 |
| `e2e-news` with new steps (featured photo from the app's own endpoint, credit and source link, lazy loading, no browser request to publishers; labelled illustrations; full article page; failed picture → labelled illustration), tablet landscape | 17/17 |
| `e2e-news-phone` (iPhone 15 size, dark scheme) | 17/17 |

Fixed during testing: IPv6 literal hosts (`[::1]`) passed the feed address check (brackets kept in the host); the article photo had zero height (its class clashed with the viewer's `.page` containment); on phones a long press could swallow the next separate tap (the suppression now applies once, only to the same card, within 0.4 s); checkboxes in dialogs sat above tall Khmer labels (preview).
Not changed: no existing test was weakened. One check (`news_images = off`) was moved into a subprocess because configuration is cached per process; the in-process version could not have failed.

Not tested: real feed pictures and real publisher pages (development network blocks them; synthetic labelled pictures are used), PHP without GD on the host (not run; the development PHP has GD), the real AI model (no paid calls), WebKit/Safari engine runs (iPhone and iPad sizes were emulated in Chromium).

## v3.4.0: Global Intelligence Centre (targeted runs, Chromium, synthetic feeds, mock AI)

| Run | Result |
|---|---|
| New `news-pipeline` (server, 62 checks): RSS 2.0 / Atom / RDF parsing, XXE file blocked, broken feed reported, paywalled source headline only; filtering (age, future dates, sport/celebrity); clustering across outlets; ranking; AI selection with invented ids rejected; summaries with invalid fact refs and bad dates dropped; summary cache; overview; AI failure → retry schedule and partial edition filled later; budget reached → headlines only, no call; AI off → headlines, no call; no feeds → error and last edition kept; lock against overlapping runs; breaking news (threshold, new → updated → earlier, morning edition unchanged, at most 2 AI calls per check); API sign-in, CSRF, `today`/`edition`/`dates`/`search`/`settings` (budget can only be lowered)/`refresh` rate limit/`ask` (sources only, references validated); cron script not reachable from the web | 62/62 |
| New `e2e-news` (browser, tablet landscape): home card; page from the navigation with freshness line, overview, all stories; Khmer text not truncated, no horizontal scroll; categories and search; detail with facts, analysis note, sources with safe links; bookmark/note/followed topic stored in the encrypted library (kind `news`); Ask AI request contains only the story's sources, answer shows a real reference; breaking news labelled new, morning edition file unchanged; read-aloud queue (stubbed speech engine); Word export with sources and links; archive dates, cross-day search, bookmarks list, older-edition notice; failed run → last edition with its date and a warning; locking closes the page | 13/13 |
| `e2e-news-phone` (same steps, iPhone 15 size, dark scheme) | 13/13 |
| New unit `newscore.test.mjs` (dates in Phnom Penh time and Khmer digits, freshness, synced-preference normalisation, filters, related stories, read-aloud queue, export text) | 6/6 |
| Guard suites chosen by the runner for the changed files (security 81, sync-api 50, sync-engine 47, e2e-sync, e2e-autosync, e2e-knowledge, e2e-docmgmt, e2e-vault, e2e-calendar-backup, api-smoke) and all unit tests | all pass |

Changed during review: one pipeline check ended in `|| true` and could never fail. It was replaced by a real check (summaries already in place are kept by the retry, not regenerated).
Fixed during testing: section headings in the news detail and overview were white on white (wrong colour token); leaving the archive before its date list had loaded raised a script error (late reply written into a removed element). Found in the preview, reproduced by a new e2e step with a slowed request (fails before the fix, passes after).

Not tested: the real feed addresses (blocked from the development network; `--check-feeds` on the server checks
them for free), the real AI model's Khmer quality (a paid trial needs approval), WebKit, background push notifications (not implemented).

## v3.3.1: presiding official (targeted runs, Chromium, synthetic letters, mock AI)

| Run | Result |
|---|---|
| New `schedule-chair` (server, 9 checks): invitation table → exact full text, name and position; signatory as chair → flagged; invitee as chair → flagged; "ក្រោមការដឹកនាំ" copied into the value → removed, person kept exactly; altered name part → dropped, marked uncertain; AI missed it but the text layer prints it → taken from the text, marked for checking; nothing printed → left blank | 9/9 |
| `e2e-schedule-tablet` with new step 2b (saved fields, details block under the title, upcoming list, home, reminder banner, edit form, editing the full text drops a stale name part) | 22/22 |
| e2e-schedule-fast 4/4, e2e-calendar-tablet 17/17, e2e-calplus 9/9, e2e-calendar-backup 4/4, plus the runner's guard suites (sync, docmgmt, knowledge, vault, security) | all pass |

Not tested: the real AI model on real invitations (needs a paid evaluation, not run without approval), WebKit.

## v3.3.0: targeted sync / authentication / encryption / data-preservation runs (Chromium, emulated devices)

As instructed, no full regression and no WebKit run. Synthetic documents only, mock AI, local lanes with sync on.

| Run | Suites | Result |
|---|---|---|
| New `e2e-autosync` (12 steps) | sign-in creates the library (0 dialogs); A's document, notes, meeting, KC history synced; server files contain no title / notes / meeting / question / password; envelope `p1…600000…`; phone joins by signing in (0 dialogs); rename travels back; device with its own library merges (2 documents each, no duplicates); wrong password refused, nothing changed; password change re-seals (old refused, new works, same key); 6 of 7 documents vanishing → asked once, *Keep* → all 7 back on both devices; restricted document not uploaded; Settings shows no set-up buttons, recovery code under Advanced; no JS errors | 12/12 |
| Existing sync suites, adapted (open *Advanced*; indicator now says *Saved* instead of hiding) | e2e-sync 12/12, e2e-syncchip 7/7, e2e-syncwork 4/4, e2e-backupcheck 7/7, e2e-workday 11/11, sync-api 50/50, sync-engine 47/47, unit 140/140, security 81/81 | all pass |
| Guard suites picked by the runner for the changed files | e2e-docmgmt, e2e-knowledge, e2e-calendar-backup, e2e-vault-chromium, e2e-hostcheck, e2e-meeting, e2e-bio (password change) | all pass |

Test changes and why: debug/test builds keep the old manual sync flow unless a test sets `mas.autoSync`, so the 80+
suites written for it still test what they were written for; the manual-flow suites open the *Advanced* section where
those buttons now live; `e2e-syncchip` expects the new always-visible *Saved* indicator (new requirement).

Found and fixed by these runs: an extra closing tag in the new Settings markup made the Settings sheet 34 px wide on
phones (Advanced buttons unreachable).

Not tested here: real iPhone / iPad Safari (WebKit), real network loss on a phone, production hosting. The v3.2.1
rollback package differs from v3.2.0 by one line and was only syntax-checked and packaged.

## v3.2.0 release candidate: targeted runs, staging rehearsal, first WebKit (iPhone / iPad) runs

Mock AI (no API key here), emulated devices, **synthetic** documents only. No physical device, no real Claude API, no
live website, no staging site yet (it needs the owner's cPanel steps); **nothing deployed**.

| Run | Result |
|---|---|
| Targeted Chromium run `--changed=e692683` (38 suites affected by v3.2 + unit tests) | **38/38 in 10 min 9 s** |
| New suites: `e2e-autobackup` (automatic encrypted backups, retention) · `e2e-speak` (read aloud) | 9/9 · 6/6 |
| Unit tests | 140/140 |
| Staging rehearsal: the v3.2.0 ZIP unpacked into an empty folder, configured like staging (`sync_enabled`, `allow_recording`, US$1 / US$10 limits, 2 GB sync quota), 24 feature suites (Knowledge Centre, OCR, calendar, schedule reading, writing, projects/tasks, transcript, sync, autobackup, read aloud, server check, security history, backup check …) | **24/24 in 2 min 3 s** |
| Chromium suites affected by the WebKit-found fixes below (`--changed`, two runs) | 12/12 · 11/11 |
| **WebKit, GitHub-hosted Ubuntu runner** (`.github/workflows/chandydocument-webkit.yml`; 36 WebKit suites, 3 lanes, PHP 8.2 and 8.3 in parallel) | see below |

### WebKit (iPhone / iPad / Safari engine) — what the runs found

WebKit cannot be installed in the development container, so the WebKit suites now run on a GitHub-hosted runner
(test-only: local PHP server, mock AI, no secrets, synthetic fixtures). Run by run:

1. **First run: 22/36.** Environment: the generated 219-page fixture was missing, and LibreOffice (one unit test) was
   not installed. Both were added to the workflow.
2. **Second run: 26/36.** The remaining failures were AI steps ending in *"cannot connect to the server"* and then
   *"connection refused"*. The workflow was changed to keep each suite's server logs, crash messages and a backtrace.
   **Cause: the PHP 8.2 test server crashed (segfault) inside PHP's opcache JIT while resuming a generator**, i.e.
   while streaming an AI answer. setup-php switches JIT on; shared hosting normally has it off. Targeted reruns:
   PHP 8.3 → `e2e-iphone15` 13/13, `e2e-library-ipad` 12/12, `e2e-chat-iphone` 31/31; PHP 8.2 with JIT off →
   `e2e-iphone15` 13/13, `e2e-chat-iphone` 31/31. The workflow now uses JIT off (switchable by hand). *Check the
   server* reports JIT on/off, and the staging plan asks for JIT off **on the staging subdomain only**.
3. **`e2e-library-ipad` (test, updated — justified):** this WebKit-only suite makes a deliberate wrong password and
   then got the v3.1 wrong-attempts alert, which covered the Settings button. It was missed when the Chromium suites
   were updated in v3.1. It now asserts that the alert appears and acknowledges it, like the others.
4. **Third run (full, JIT off): PHP 8.3 35/36, PHP 8.2 34/36, no crash.**
   - **Application bug, fixed:** `e2e-outline-webkit`, *current section is highlighted while scrolling* (both PHP
     versions). Rebuilding the contents panel did not update the remembered current section. Scrolling back into
     that section then marked no row, and a folded current section marked nothing. The rebuild now marks the current
     row (or its visible parent). The test waits up to 3 s for the highlight instead of a fixed 450 ms, with the same
     comparison.
   - **Test timing, fixed (justified):** `e2e-chat-iphone` palm step (PHP 8.2 only; passed in three other runs). By
     design, "stylus in use" lasts 2.5 s after the pen was last seen. On the loaded runner the previous step ended
     earlier than that, so two finger touches correctly drew ink. The pen now hovers (no ink) 0.9 s before the
     touches, so the step tests the stylus-in-use case it describes. No assertion was removed.
5. **Fourth run (full, with the fixes above): not waited for.** It was left running on GitHub Actions (run
   47345736621) when the owner moved the project on to staging and physical-device testing. Its result is on the
   repository's Actions page. No further automated test cycles are planned before staging.

### Known minor issues, deferred to real-device testing (none involves security, data loss, encryption or crashes)

| Issue | Status |
|---|---|
| PHP 8.2 with opcache JIT **on** crashed the PHP test server while streaming AI answers | Hosting-configuration issue, not app code. *Check the server* shows JIT; staging should have JIT off (the usual default). PHP 8.3 is unaffected. Verify on staging. |
| Fourth WebKit run result not reviewed | Check the Actions page; any failure goes on the device checklist |
| Palm-rejection timing (2.5 s "stylus in use" window) | Behaves as designed; tune from real stylus use if it feels wrong |
| Safari print: no margin header/footer | Known browser limit (checklist 4.7) |
| Khmer read-aloud voice on Apple/Windows | Depends on device voices (checklist 4.8) |
| Word in-place editing | Not built (about 2–3 days, free route documented) |

What WebKit on Linux does **not** prove: real iPhone/iPad hardware, iOS Safari's own limits (memory, background
suspension, storage eviction), Apple Pencil, or Khmer fonts as shipped by Apple. These remain in the device
checklist (`docs/STAGING-DEVICE-CHECKLIST.md`).

## v3.1.0 release candidate: full regression (Chromium), targeted follow-up, preview, package

Local PHP 8.2, **mock AI** (no API key here), **emulated** devices (Playwright Chromium), **synthetic** documents
only. No physical device, no real Claude API, no live website; **nothing deployed**.

**WebKit (iPhone / iPad / Safari) was not run for v3.1.** This development container has only Chromium installed;
the 35 WebKit variants of the suites were skipped by the runner (`--chromium`) and are listed as *deferred*, not as
passed. They should be run on a machine with Playwright WebKit (`node tests/run.mjs --full`), and Safari is covered
by the real-device step of `docs/STAGING-PLAN.md` §4.

| Run | Result |
|---|---|
| Full regression `node tests/run.mjs --full --chromium` on 26e4f14 (53 Chromium suites + unit tests, 3 lanes) | **48/53 in 16 min 25 s** — 5 failures, one cause, investigated (below) |
| Each failed suite re-run alone after the fix (`e2e-meeting`, `e2e-totp`, `e2e-robustness`, `e2e-bio`, `e2e`), plus `e2e-sechistory` | 24/24, 8/8, 10/10, 7/7, 24/24, 7/7 |
| Targeted run `node tests/run.mjs --changed=26e4f14 --chromium` on ed39fd9 (17 suites affected by the fix + unit tests) | **18/18 in 2 min 37 s** |
| Upgrade matrix (`e2e-upgrade-matrix`, part of the full run) | 31/31 |
| `tests/security.sh` (part of the full run) | 81/81 |
| Unit tests | 135/135 |
| Preview test against `chandydocument-preview-v3.1.html` (Chromium) | 5/5 |
| Release ZIP `dist/archive/pdf-meeting-assistant-v3.1.0.zip` (40 MB, SHA-256 in `.sha256`) unpacked into an empty folder and run as a fresh install (own storage and mock API; the test harness copied beside it, not into the package) | no `config.php`, no stored data, no fixtures; version 3.1.0; `e2e-launch` 7/7, `e2e-sechistory` 7/7, `e2e-backupcheck` 7/7 (each on a fresh store — `e2e-sechistory` run straight after another suite on the same store saw that suite's sign-ins and failed 4/7, as expected for a test that counts events) |
| Live site, public read-only checks `tools/verify-live.sh https://chandyhack.com` (no password, no AI request) | 38 OK, 0 failed, 1 warning (http→https redirect not checkable from this network) — the live site is **v1.8.2** |

New v3.1 suites (all in the full run): `e2e-sechistory` 7/7, `e2e-backupcheck` 7/7, `e2e-signedupdate` 7/7,
`e2e-launch` 7/7, `e2e-calplus` 9/9, `e2e-transcript` 7/7, `e2e-syncchip` 7/7, `e2e-gdrive` 6/6, `e2e-syncwork` 4/4,
`e2e-hostcheck` 5/5, plus new steps in `e2e-write`, `e2e-work` and the unit tests.

### Failures found, and what they were

All five had one cause: the new v3.1 alert *"wrong passwords or codes since your last sign-in"* (shown after a
successful sign-in when wrong attempts were recorded, `secui.js`).

1. **Application bug, fixed.** On a first sign-in the alert replaced the first-run privacy notice that was already
   open, so the notice could no longer be answered (`e2e`, sign-in step). The alert now waits until any open dialog
   has been answered; `e2e` checks that the notice comes first and the alert after it.
2. **Older tests, updated (justified).** `e2e-meeting` (password change), `e2e-totp` (wrong code), `e2e-robustness`
   (wrong password), `e2e-bio` (wrong password; stale fingerprint password) all make deliberate wrong attempts and
   then sign in. The alert is correct there and its content is tested in `e2e-sechistory`; the tests were written
   before it existed and their next taps were blocked by it. They now **assert that the alert appears** and dismiss
   it — no assertion was removed or loosened.

## v3.0.0 release candidate: full regression, targeted follow-up, working day, preview, sweep, package

Local PHP 8.2, **mock AI** (no API key here), **emulated** devices (Playwright Chromium and WebKit),
**synthetic** documents only. No physical device, no real Claude API, no live website; **nothing deployed**.

| Run | Result |
|---|---|
| Full regression `node tests/run.mjs --full` on 6d54452 (77 suites + unit tests, 4 lanes) | **75/78 in 19 min 5 s** — 3 failures, all investigated (below) |
| After the fixes: `e2e-compat-v16`, `e2e-compat-v17`, `e2e-ocr-ipad` | 5/5 and 6/6 runs of the compat suites (quiet and under load); OCR iPad 3/3 |
| Targeted run `node tests/run.mjs --changed=6d54452` (v30b: suites affected by the release-candidate changes) | **20/20 in 3 min 30 s** |
| `e2e-workday` (new: a whole working day across tablet + phone, synced) — Chromium tablet and WebKit iPad | 11/11 each |
| `tests/security.sh` | 81/81 |
| Unit tests | 129/129 |
| Preview tests against `chandydocument-preview-v3.0.html` (v30, v20, v18, v17, v16, v13, library, scan, search, base) | 10/10, 8/8, 15/15, 11/11, 11/11, 22/22, 8/8, 10/10, 8/8, 14/14 |
| 28-profile browser sweep `bash tests/run-sweep.sh` | **27/28** profiles 7/7; **iPhone SE (1st gen)** failed the layout audit → fixed (below) → 7/7, and iPhone SE, Galaxy S24, Android PWA re-run 7/7 |
| Release ZIP `dist/pdf-meeting-assistant-v3.0.0.zip` (39 MB) unpacked into an empty folder and run as a fresh install (own storage and mock API; the test harness copied beside it, not into the package) | no `config.php`, no stored data, no key or real password; `public/` identical file for file to the tested tree; service-worker cache `mas-v3.0.0`. API smoke all 10 checks as expected; tablet 24/24; working day 11/11; writing 15/15; iPhone 15 13/13. SHA-256 in `dist/archive/pdf-meeting-assistant-v3.0.0.zip.sha256` |

### Failures found, and what they were

1. **`e2e-ocr-ipad` — Pause tap missed (test timing; the related app bug was fixed earlier).** In v2.7 the
   OCR progress line was found to overwrite "paused" after Pause (app.js fixed then). In the full regression the
   remaining failure was the test's own click: Playwright waited for the button to be "stable" on a busy WebKit
   thread while a 2-page scan finished. The test now checks and taps the button in one step in the page — the
   same user action, the same assertions afterwards.
2. **`e2e-compat-v16` / `-v17` — version pattern (test update, justified).** They asserted the newer build is
   1.7–1.9 or 2.x; 3.0.0 failed the first check and the rest cascaded. The intent ("this is the newer build") is
   unchanged; the pattern now also accepts 3.x.
3. **Working-day simulation — second device had "no text" (application bug, fixed).** On the phone, task
   suggestions, the consistency check and copy-for-editing used a document that was only in the cloud, so its
   text had never been read there. `library.ensureText` now downloads the document and reads its text on the
   device (never the server; extracted text is still not synced).
4. **Recorder — length reset by the last piece (application bug, fixed)** in `e2e-record` (10/11 → 11/11).
5. **Preview test — Word export named `download` (test environment, not the app).** In this container no
   locale is set, and Linux Chromium then saves any non-ASCII download name (Khmer, Chinese, even `é`) as
   `download`. With `LANG=C.UTF-8` the same page saves `លិខិតអញ្ជើញ.docx` correctly. The test runners now
   default to a UTF-8 locale; the app is unchanged. Real tablets and phones have a UTF-8 locale, but **this has
   not been checked on a physical Android device**.
6. **Older preview tests** (v13–v20) checked that the notice says "v2.0.0"; they now accept v2.0.0 or v3.0.0 and
   run against both builds. The v3.0 notice again says Ask AI is simulated and that the preview does not really
   read handwriting (the v3.0 text had dropped that disclosure — corrected, not hidden).

7. **Sweep — iPhone SE (1st gen, 320 px): "Continue reading" hidden behind the bottom bar (application bug,
   fixed).** The Khmer labels wrap on that width, making the bar ≈ 81 px tall, but the home screen kept a fixed
   66 px free. The page now measures the bar and keeps exactly its height free (also for the toast position).
   Targeted run for the changed files (`--changed=76809cc`): **20/20 suites in 3 min 7 s**.

No test was weakened or skipped to get a pass; no failure was "rerun until green".

### Not tested (honestly)

- The real Claude API (answer quality, citations, drafting, cost): no key in this environment. AI results in
  all runs come from the mock server, and in the preview from a labelled local simulation.
- Physical devices: iPad/Android stylus feel, OCR speed and heat, reminders when the screen is off,
  fingerprint/face unlock, microphone recording, file names of Khmer downloads on real Android.
- The live website and cPanel hosting: not accessed, not deployed. The package is ready (DEPLOYMENT-ROLLBACK-PLAN).
- Moving real documents: none were used or migrated.


# Earlier sections (v2.0.0 report, with the v2.1 – v2.5 runs added above it at the time)

## v2.4 step 2 (two documents) and v2.5 (personal secretary): targeted runs

Local PHP 8.2, **mock AI**, **emulated** devices, **synthetic** documents. No physical device, no real API, nothing
deployed. No full regression (deferred list in docs/ROADMAP-TRACKER.md).

| Run | Result |
|---|---|
| `node tests/run.mjs --changed` (run v24b: 48 suites selected by the changed files, snapshot before the two-document and secretary code) | **48/48 suites passed in 13 min 13 s**; 17 suites not selected (deferred list) |
| `e2e-multidoc` — Chromium tablet, WebKit iPad Pro 11, WebKit iPhone 15 | 10/10 each |
| `e2e-secretary` — Chromium tablet, WebKit iPad Pro 11, WebKit iPhone 15 | 14/14 each |
| `e2e-work` — Chromium tablet, WebKit iPad (after *Today* became the first tab) | 16/16 each |
| `tests/security.sh` (now also: `knowledge` and `tasks` need sign-in, `tasks` needs the CSRF token, empty text refused before any AI call) | 72/72 |
| unit tests | 122/122 |

Found and fixed while testing: (1) `e2e-multidoc` used the mouse wheel, which mobile WebKit does not have — the
step now scrolls the second pane directly (same check); (2) my first "stored encrypted" check in `e2e-secretary`
could not fail (it replaced binary data before looking) — replaced by the check used in `e2e-work`, which decodes
the stored entry and looks for the task words. No application fault was found in these two features by these runs.

Not tested: the task suggestions and meeting briefings with the real model (no API key in this environment);
touch-dragging the divider on a physical tablet; any of this on real hardware. The suites changed since run v24b
(`work`, `secretary`, `multidoc`, `security`) were run individually as listed, not as one combined run.

## v2.2 completion, v2.3 Knowledge Centre, v2.4 step 1 (projects, tasks, advanced search): targeted runs

**No full regression was run for this checkpoint** (owner's instruction: full runs only at major integration
checkpoints and the final v3.0 release). The suites not run are listed in docs/ROADMAP-TRACKER.md → "Deferred
tests". Everything here is local PHP 8.2, **mock AI**, **emulated** devices (Chromium and WebKit), **synthetic**
documents. No physical device, no real API, nothing deployed.

| Run (`node tests/run.mjs …`) | Result |
|---|---|
| Full regression of v2.2 step 4, stopped at the owner's request after ~40 min | the 11 suites + unit that had finished had all passed (tablet 24/24, v13-chromium 52/52, scan ×2, vault ×2, compare-chromium, compare-webkit, ai-robust-tablet, meeting, library-ipad); suites in flight were ended by the stop and are **not** counted as passed or failed |
| `--changed` after v2.2 step 4 (21 suites, 8 min) | 20 passed: unit 100/100, sync-api 50/50, sync-engine 47/47, vault 11/11, security 68/68, api-smoke, bulk 9/9 ×2, compare-ipad 24/24, pen ×3 26/26, sync 12/12 (Chromium and WebKit), docmgmt 14/14 ×2, ocr 13/13 ×2, calendar-backup 4/4, malformed-tablet. 1 failed: v13-webkit (see below) |
| `--changed` with v2.3 (44 suites, 13 min) | 40 passed, incl. `e2e-knowledge` 14/14 (Chromium tablet and WebKit iPad), docmgmt 15/15 ×2, upgrade matrix 31/31, update scenarios, compat v1.6 / v1.7, chat ×3, design ×4, schedule, robust, ai-robust ×2. 4 failed — all traced to the test infrastructure or to a test artefact (below), then re-run |
| Re-run of the failed suites after the fixes | meeting 24/24, compare-chromium 24/24, v13-chromium 52/52, v13-webkit 28/28, knowledge 15/15 ×2 (with the saved-preferences step), security 68/68 |
| v2.4 step 1 | unit 117/117 (8 new: `workcore`), `e2e-work` 16/16 (Chromium tablet), 15/15 (WebKit iPad, before the advanced-search step was added), docmgmt 15/15 ×2, library-ipad 12/12, sync 12/12, sync-engine 47/47, sync-api 50/50 |

### Failures found by the targeted runs (all investigated, none rerun-until-green)

1. **Lane mock AI servers killed by `security.sh`.** The new runner runs the fixed-port chain next to the lanes;
   `security.sh` ended with a `pkill` pattern that matched every mock AI. Suites running at that moment lost their AI
   ("cannot connect to AI" in `e2e-meeting`, timeouts in `e2e-compare-chromium`). Fixed in `security.sh` (it stops
   only its own servers). Both suites pass with `security` running alongside.
2. **`e2e-v13`: "no new AI request".** Not a timing problem. The five fixtures are the same letter in five formats;
   circling the same sentence in the next file within 15 s was refused by the server's double-tap protection
   (same mode, page and text). The old test waited 300 ms and read the *previous* file's request, so it had never
   checked these requests. Two changes: the protection's fingerprint now includes the document's name (the same
   words in a different document are a different request; `public/api/ask.php`), and the test gives each fixture
   its own title, as five real documents would have. `security` still checks that an identical request is refused.
3. **AI rules did not cover two endpoints** (found while wiring the Knowledge Centre): reading a schedule and
   handwriting transcription were not checked against the document's classification. Both are now in the single
   check in `ai.js`; `e2e-docmgmt` has a step for the schedule case (restricted document → refused, 0 requests).
4. **`e2e-work` first run**: typing the next entry while the previous one was being saved lost the text (the screen
   was redrawn after the encrypted write). The screen is now redrawn at once and writes are queued in order.

### Known limits of what was tested

- **WebKit offline opening** of a document kept on the device cannot be shown in the emulator: Playwright WebKit's
  offline switch makes every Blob read fail (`NotReadableError`) and bypasses the service-worker cache, for any
  page, not only this app. `e2e-sync` on WebKit opens the document online and says so. **Needs a real iPad/iPhone.**
- Knowledge Centre answers come from the **mock** AI (it builds an answer from the passages it is sent, with one
  real quote, one invented quote and one citation of a source that was not sent, to exercise the checks). Answer
  quality with the real API is **not measured**.
- Retrieval figures (unit test, synthetic library, Node): 11–12 of 12 Khmer questions rank the right topic first
  among 120 letters; 2 000 letters are searched in about 30 ms after about 40 ms of preparation. Real documents,
  OCR noise at scale and real devices: **not measured**.
- Sync of projects and tasks between two devices is covered by the merge unit test and by the sync engine treating
  the new entry like the calendar; a two-browser test for it is **not written yet** (deferred list).

## v2.2 step 3 — on-device Khmer/English OCR, search inside text: full regression

Commit b93566b, `bash tests/run-parallel.sh` on four local lanes, synthetic documents only, mock AI, emulated devices.

| Result | Detail |
|---|---|
| 59 of 60 suites passed first time | includes the new `e2e-ocr` (Chromium tablet 10/10) and `e2e-ocr-ipad` (WebKit iPad 10/10), all unit tests, upgrade matrix, sync, bulk import, document management |
| 1 failed once under full parallel load | e2e-pen-ipad, the same save/reopen render check that read 0,0 once in the v2.1 run (24/25). Rerun alone: **2 × 25/25**. Recorded as a load-timing intermittent, not hidden; the ink code was not changed in this step |
| Viewer change checked | PDF.js now always uses its own JPEG decoder (`isImageDecoderSupported:false`): WebKit's ImageDecoder drew page 1 of `tests/fixtures/ocr/scan-2pages.pdf` completely white. All viewer, scan, outline, compare and pen suites passed with the change |

OCR accuracy (characters, spaces ignored, against the exact text drawn by `tools/make-ocr-fixtures.cjs`): clean page
99.6 %, degraded photo 98.9 %, sideways 99.6 % (turned 270° automatically), upside down 99.8 %, table page 94.4 %
(81.3 % before table borders were removed), 2-page scanned PDF 97.2 % (Chromium) / 98.0 % (WebKit). A deliberately
unreadable photo (confidence 21 %) stored no text. Time in this container: ≈ 1–2 s per upright page, 4–6 s for a
sideways one, ≈ 18–20 s for the 4-document test set including the first engine load. **Not measured:** real
photographed letters, real tablets/phones (speed, memory), handwriting (not supported by the engine).

## v2.2 checkpoint (steps 1–2) — document organisation, bulk import, on-device text reading: full regression

Run on commit `df0f4d9` (no code changed during the run). Local PHP 8.2 server, mock Claude API, **emulated** devices
(Chromium and WebKit), synthetic documents only. No physical device, no real API, nothing deployed.

| Result | Suites |
|---|---|
| **58 of 58 passed first time** | all earlier suites, plus: unit `bulkimport` 6/6, `docintel` 8/8, `docmeta` 8/8; `e2e-docmgmt` 11/11 (Chromium tablet and WebKit iPad); `e2e-bulk` 9/9 (both); upgrade matrix 31/31; security 68/68; API smoke |

New measurements (this container's CPU, emulated devices): 300-file import 3.5 s (Chromium) / 17.7 s (WebKit);
text of 380 documents read on the device in 8 s / 24 s; a 2 000-document library draws its list in 62–68 /
185–211 ms and searches names in 29–37 / 63–105 ms.

Test changes made in this phase, each justified:
- **Upgrade matrix**: the allowed, self-repaired mixed-version start is now accepted for any upgrade phase (still at
  most once per upgrade, never on roll-back). Until v2.1 no existing module gained an export, so from v1.8.1+ the mix
  went unnoticed; v2.2's `app.js` imports a new `ai.js` export, so a v1.8.2 / v1.9 service worker's cached `ai.js`
  now fails visibly and the update keeper repairs it — the per-version steps prove the new version then runs with
  all data. Before the change the suite failed (30/31) on exactly this; after, 31/31.
- **e2e-docmgmt / e2e-bulk**: two waits used a page function returning a Promise, which Playwright treats as true at
  once (they never waited) — replaced by polling from the test. The bin dialog assertion follows the new wording
  ("nothing is removed automatically").
- **e2e-bulk**: files and folders on disk use ASCII names, because Playwright 1.63's upload hangs when the chosen
  folder's path contains Khmer and passes files under Khmer sub-folders as 0 bytes (reproduced in isolation; the app
  correctly reported them as empty files). Khmer folder names are covered by the typed base folder and the unit test.
  On WebKit the test uses the multiple-file picker, as iPad Safari has no folder picker. The single permitted request
  is the existing `sync.php {"a":"info"}` availability check (no document content).

Bugs found by these tests and fixed: text reading failed for every document (wrong file property, error swallowed);
the import never let WebKit repaint (progress froze, Pause untappable on iPad); a stopped text queue was not restarted.

## v2.1 checkpoint — sync, two-step sign-in, fingerprint/face unlock, key change: full regression

Run on commit `e5312a7` (no code changed during the run). Local PHP 8.2 server, mock Claude API, **emulated**
devices (Chromium and WebKit), synthetic documents only. No physical device, no real API, nothing deployed.

| Result | Suites |
|---|---|
| 52 of 54 suites passed first time | unit (all files, incl. new docintel 8/8 and docmeta 8/8 run separately), sync-api 50/50, sync-engine 47/47 (key change incl. both interruptions), e2e-sync 10/10 (key change through the screens), e2e-totp 7/7, e2e-bio 7/7 (Chromium **virtual** authenticator), upgrade matrix 31/31, update scenarios 5/5, compatibility v1.6 5/5 / v1.7 6/6, security 68/68, API smoke |
| 2 failed once under full parallel load | e2e-outline-webkit (same scroll-tracking timing step as the previous run) and e2e-pen-ipad (one save/reopen render check read 0,0). Rerun alone: **3 × 20/20** and **3 × 25/25**. Neither feature was changed in v2.1. Recorded as load-timing intermittents, not hidden. |

Found and fixed after the run: in Settings (turn two-step sign-in off, new backup codes, confirm password), a right
password cleared the per-address failure counter, so alternating the right password with guessed codes was only
held back by the global limit (30/hour). New `Auth::verifyPassword` never clears failures; e2e-totp step 5b checks it
(fails on the old code, passes now: **8/8**); security 68/68, API smoke, e2e-vault 11/11 and e2e-bio 7/7 rerun after.

### Earlier v2.1 run (sync only)

Run on commit `63c0678`'s code (the sync engine security change landed while the run was in progress; all sync suites
ran on the final code). Local PHP 8.2 server, mock Claude API, **emulated** devices (Chromium and WebKit), synthetic
documents only. No physical device, no real API, nothing deployed.

| Result | Suites |
|---|---|
| 51 of 52 suites passed first time | includes unit (all files), sync-api 47/47, sync-engine 31/31, e2e-sync 9/9, upgrade matrix 31/31, update scenarios 5/5, compatibility v1.6 5/5 and v1.7 6/6, security 68/68, API smoke |
| 1 failed once | e2e-outline-webkit (iPhone 15): "current section is highlighted while scrolling" showed nothing at one scroll position under full parallel load; rerun alone 3 × 20/20. Same timing class as the v2.0 intermittent table (scroll tracking under CPU load); the feature is unrelated to sync and was not changed. |

Sync-specific checks: the server's files contain no synthetic title, notes, meeting name, recovery code or key;
a tampered record and an old record passed off as newer are refused with local data kept; a server-side "deleted"
flag without an encrypted deletion record does not delete anything; a removed device is refused at once and keeps its
documents; documents downloaded from the server are bit-identical (9.5 MB, 101-page PDF).

## Read this first: what was tested, and how

| Kind of testing | Done for v2.0.0? |
|---|---|
| **Automated, emulated devices** (Chromium, WebKit = Safari engine, Firefox; tablet, phone and desktop profiles; a local copy of the server) | **Yes — everything in this report** |
| **Simulated AI** — schedule reading, answers, Ask AI, handwriting: a local mock of the Claude API returns the *expected* answer for each synthetic letter. It tests what the app does with an answer, **not** how well the real AI reads Khmer letters. | **Yes** |
| **Real Claude API** (accuracy, speed and cost of the cheaper vs the main model) | **No — approved, but not run**: this container has no API key (see "Real model comparison" below). No numbers are simulated. |
| **Physical devices** (Samsung tablet, Galaxy phones, iPhone, iPad, computers) and real system notifications | **No.** docs/V2-CHECKLIST.md lists what to check. |
| **Live server** (chandyhack.com) | **No.** Not touched, not deployed. |

All test letters are **synthetic** (`tests/fixtures/schedule/`, invented institutions, names and dates). The three
real letters you sent were used only to shape the layouts; they are not in the repository.

## Release candidate and final run

Release candidate: commit `8828987` on branch `claude/pdf-meeting-assistant-uqxz2r` (the ZIP and the preview were
built from it). The full regression ran on 3 Dec 2026 from clean storage with `tests/run-parallel.sh` (four lanes,
each with its own server, mock API and empty storage, then the fixed-port suites) on commit `2e1e59c`. The only
application change after that is a one-line fix found while checking the ZIP (the meeting form taking focus away,
see below); after it, every suite that touches the calendar or schedule reading, the 28-profile sweep, all preview
suites and the ZIP smoke test were run again on `8828987` and passed.

**Result: 49 suites. 48 passed first time; the upgrade matrix failed because a server left over from an
interrupted earlier run was still holding its port (see below) and passed 31/31 when run again on the same code.
All 832 steps pass. Unit tests 67/67, security 68/68, API smoke passed. Preview suites 107/107.
Device sweep (`tests/run-sweep.sh`): 28 of 28 profiles — Android tablets, phones and foldables, iPhones, iPads, Windows and Mac browsers, Firefox, Telegram / Facebook / Messenger-style in-app browsers — 7/7 each, now including the calendar month, week, upcoming and new-meeting form in light and dark.**

| Suite | Engine / profile | Result |
|---|---|---|
| **Calendar**: month/week/day/upcoming, add/edit/cancel/restore/delete, clashes, repeats, Khmer dates, reminders (incl. the new picker, custom reminders, default reminders, evening-before, help per platform), .ics export, lock/unlock, phone layout | Galaxy Tab S4 · iPhone 15 (WebKit) | 16/16 · 16/16 in the full run; 17/17 · 17/17 with check 3b on `8828987` |
| **Calendar in backup/restore** | Chromium | 4/4 |
| **Reading letters into the calendar** (simulated AI): label table, letter with reference and reply-by, phone scans, duplicates, programme with clash, postponement, cancellation, report, missing date, date not in the quote, "show in document", home scan, library menu, server error, Android share, **new: same-day letter, letter without a meeting date, wrong weekday, English e-mail with dress code, numbered memo with three items** | Galaxy Tab S4 · iPad Pro 11 (WebKit) | 21/21 · 20/20 (Android share is Chromium only) |
| Cheaper model first, main model as fallback (simulated) | Chromium | 4/4 |
| Ask AI and handwriting | Galaxy Tab S4 · iPhone 15 · iPad Pro 11 | 31/31 each |
| Redesign / dashboard checks | Galaxy Tab S4 · iPad · iPhone 15 · desktop | 10 · 10 · 9 · 10 |
| Robustness · AI robustness · damaged documents | tablet · iPhone / iPad | 10 · 9 · 8 · 8 · 12 · 12 |
| Upgrade matrix v1.6.0 / 1.7.0 / 1.8.0 / 1.8.2 / 1.9.0 → 2.0.0 and roll-back | Chromium with SW · Telegram-style without SW | 31/31 (rerun, see below) |
| Update scenarios · compatibility with v1.6 / v1.7 | Chromium | 5/5 · 5/5 · 6/6 |
| Pen engine · compare · contents · search · library · meeting simulation · scanner · Note Pen and notes · basic phone flows | Chromium / WebKit | all passed (25 ×3, 24 ×3, 20 ×2, 15 ×2, 11 ×2, 12, 24, 25 + 2, 52 + 28, 13 ×3, 24) |
| Unit tests (incl. reminder kinds, dress code export, weekday reader) · security · API smoke | Node · PHP | 67/67 · 68/68 · pass |

## The deployment ZIP

`dist/pdf-meeting-assistant-v2.0.0.zip` (31 MB, 6,824 files), built from `8828987`:
SHA-256 `e385a9ef60bca666b84cf77c12dd7e4e61782dbd58bd4600b347cc7f5d93a3bc`.
Unpacked into an empty folder and run as a fresh install (own storage, own mock API for each suite): no
`config.php`, no stored data, no key or real password; `public/` identical file for file to the tested one;
version 2.0.0, service-worker cache `mas-v2.0.0`. API smoke passed; basic tablet suite 24/24; calendar on
iPhone 15 17/17; schedule reading 21/21. (Found while building it: Composer's `.git` folders had made the first
build 93 MB; the build script now leaves them out.)

## Intermittent failures — investigated, not rerun away

| Failure | Cause | What was done |
|---|---|---|
| Ask AI "Stop keeps what has arrived" timed out on iPhone and iPad under load (twice in the earlier full run) | **Test timing, not the app.** The simulated answer streams completely in about 160 ms; the test had to press Stop in that window, and WebKit under a four-lane load checks the page less often. A diagnostic added to the test confirmed the answer had already finished. | For this one step the mock streams slowly (its existing "slow" mode, 3 s per piece) so Stop really lands mid-answer. The checks are unchanged. Passed in the final run on all three profiles. |
| Schedule test steps 15b–15e failed once with "too many requests a minute" | **The app's own protection** (12 AI requests a minute) working as designed — the new steps sent letters faster than a person can. | The test now waits like a person when it would exceed 10 a minute (as the Ask AI test already did). The limit itself is unchanged. |
| Upgrade matrix 5/31 in the final run | A web server from the interrupted earlier run (stopped to test the final code) was still on port 8096 and answered instead of the matrix's own server. | Stopped it; rerun 31/31. The matrix now refuses to start when its ports are taken, with a clear message, instead of testing the wrong server. |
| Calendar on iPhone: a meeting typed in the test was "not saved" (1 run in 3, found while checking the ZIP) | **A real, small app bug.** The new-meeting form put the cursor in the title 60 ms after opening, without checking whether a field was already in use. When the device is busy that moment comes later, and it moved the cursor away from the field just tapped — the test's (or his) typing went into the title. | Fixed: the title is focused only if no field of the form has the cursor yet. New check 3b fails without the fix and passes with it; the calendar suite then passed 6 of 6 times, three at once in parallel on iPhone/WebKit. |
| Calendar on iPhone: linked document opened before its page was restored; bottom bar hidden after full-screen chat; schedule tests on iPad could not intercept requests | Found earlier in v2.0 testing | Fixed in the app (wait for the restored page) or explained (the bar is hidden by design; WebKit cannot intercept requests of a service-worker page, so that suite blocks the worker on WebKit). Passed in the final run. |

### Tests that were changed, and why (none was weakened)
- `e2e-chat.cjs`: slow simulated stream for the Stop step (above); a diagnostic message when the stream does not start.
- `e2e-schedule.cjs`: paced to the app's rate limit; review-card warnings about dates use their own marker, so
  the existing "clash" check still looks only at clashes; five new steps.
- `e2e-upgrade-matrix.cjs`: refuses to run on a busy port.
- `e2e-calendar.cjs`: new step 3b (above) and a clearer message when a meeting is not found.
- `make-schedule-fixtures.cjs`: five new synthetic letters; the dress code of the label-table letter moved from
  "instructions" to its own field (the app now has one).

## Real model comparison (cheaper vs main model) — not run

You approved a limited comparison with synthetic letters. It needs a Claude API key inside this environment,
and none is available here: the environment cannot store a key for the Anthropic API as a network secret, and I
will not ask for the key in chat. **No accuracy, speed or cost figures are claimed or simulated.** What is
ready: the tool `tests/schedule-eval.mjs`, 15 synthetic letters and scans with correct answers (now covering dress code,
same-day letters, missing dates, wrong weekdays, English e-mail and numbered memos), and new scores for
"dates mixed up" (meeting date confused with the issue, reply-by or old date) and invented values. How to run it:
docs/SCHEDULE-MODEL-COMPARISON.md. Until it is run, the app uses the main model for schedule reading; the cheaper
model stays off.

## Reminders — what was tested and what was not
- Tested (emulated): presets and custom reminders are stored, shown in Khmer, exported in .ics (every reminder as
  an alarm), the in-app banner fires at the right time, a missed reminder is shown "late" after reopening (up to
  6 h, never after the start), default reminders apply to new meetings.
- **Not tested**: real system notifications on a phone, tablet or computer, notifications with the app closed,
  battery savers, iOS behaviour. The per-platform limits shown in the app are from the browsers' documented
  behaviour, not from tests on real devices.

## Known limitations and what is still unverified
- Physical devices and real notifications: none tested.
- Real Claude API: not called for v2.0.0 (see above).
- iPhone / iPad: no reminders while the app is closed (needs server push — possible later); use .ics export.
- Live hosting and the hosting check results: not seen yet (docs/HOSTING-CHECK.md).
- A cancelled meeting that is not in the calendar (numbered memo, item 3) is shown as a card that is not selected;
  adding it is possible but not needed.

# Earlier: testing report — v1.9.0 (premium interface redesign + full quality-assurance pass)

## Read this first: what was tested, and how

| Kind of testing | Done for v1.9.0? |
|---|---|
| **Automated, emulated devices**: real browser engines (Chromium = Chrome/Edge/Samsung Internet engine, WebKit = Safari engine, Firefox) with device profiles (screen size, touch, user agent), synthetic pen/finger events, a local copy of the server | **Yes — everything in this report** |
| **Simulated AI**: every AI answer in these tests comes from a local **mock** of the Claude API (`tests/mock-anthropic.mjs`) or, in the preview, from `preview/mock-ai.js`. No AI credit was used. | **Yes** |
| **Real Claude API** | **No.** v1.9.0 does not change what is sent to Claude or how answers are read, except the client-side timing fix in `ai.js` (below). The production app has no simulated answers. |
| **Physical devices** (Samsung tablet + S Pen, Galaxy phones and foldables, Pixel, iPhone, iPad + Apple Pencil, Windows/Mac computers) | **No.** See the physical-device checklist at the end of this section. |
| **Real in-app browsers** (Telegram, Facebook, Messenger apps) | **No.** Emulated by their user agents, without service worker; the real apps may differ. |
| **Live server** (chandyhack.com) | **No.** Not touched, not deployed. |

Nothing in this report claims universal compatibility or zero bugs. Emulation checks layout, logic and
browser-engine behaviour; it cannot check S Pen/Apple Pencil hardware, real touch latency, real GPU speed
of the glass effect, real memory limits, the real in-app browsers or the live host's caching.

## Release candidate and final run

Release candidate: commit `d6d478d` on branch `claude/pdf-meeting-assistant-uqxz2r` (the ZIP and the preview
were built from it). The whole regression was run once more on exactly this code, from clean storage, on
2 Dec 2026, 22:48–23:11 UTC (`tests/run-parallel.sh`: four lanes, each with its own server, mock Claude API and
empty storage), followed by the 28-profile sweep (`tests/run-sweep.sh`).

**Result: 42 of 42 suites passed, 677 of 677 steps, no failures and no reruns. Unit tests 53/53, security 68/68,
API smoke passed. Device sweep: 28 of 28 profiles, 6/6 each.**

| Suite | Engine / profile | Result |
|---|---|---|
| Redesign checks (`e2e-design-v19`) | Galaxy Tab S4 · iPad Pro 11 landscape · iPhone 15 · Windows desktop | 10/10 · 10/10 · 9/9 · 10/10 |
| **New** robustness: long names, storage refusing writes, rapid taps, 8× open/close of every sheet, very long answer, 6 rotations, 20 openings | Galaxy Tab S4 · iPhone 15 | 10/10 · 9/9 |
| **New** AI robustness (simulated AI): double-tap, stop, slow, stalled, hanging, retry | Galaxy Tab S4 · iPad Pro 11 | 8/8 · 8/8 |
| **New** damaged and hostile documents | Galaxy Tab S4 · iPad Pro 11 | 12/12 · 12/12 |
| **New** upgrade matrix v1.6.0 / 1.7.0 / 1.8.0 / 1.8.2 → 1.9.0 and roll-back | Chromium with SW · Telegram-style without SW | 25/25 |
| **New** update scenarios: during a meeting, interrupted, old cached page, restart, offline restart | Chromium | 5/5 |
| Ask AI and handwriting | Galaxy Tab S4 · iPhone 15 · iPad Pro 11 | 31/31 each |
| Pen engine, palm rejection, gestures | Chromium · iPad portrait · iPad landscape | 25/25 each |
| Compare mode · contents | Chromium / iPhone / iPad · Chromium / iPhone | 24/24 ×3 · 20/20 ×2 |
| Encrypted library, meeting simulation with data-loss cases, iPad library, 240-cycle endurance | Chromium / WebKit | 11/11 ×2 · 24/24 · 12/12 · pass |
| Scanner (simulated camera) | Chromium / WebKit | 25/25 · 2/2 |
| Android input, Note Pen, notes, layouts, document types | Chromium / WebKit | 52/52 · 28/28 |
| Search and navigation | Chromium / WebKit | 15/15 ×2 |
| Basic flows: Android tablet · iPhone SE / 15 / 15 Pro Max | Chromium / WebKit | 24/24 · 13/13 ×3 |
| Compatibility with released v1.6.0 and v1.7.0 | Chromium, two servers | 5/5 · 6/6 |
| Unit tests · security · API smoke | Node · PHP | 53/53 · 68/68 · pass |
| Preview suites on the v1.9 preview (simulated AI) | WebKit | 14 · 8 · 22 · 10 · 8 · 11 · 11 · 15 — 99/99 |

**The deployment ZIP itself** (`dist/pdf-meeting-assistant-v1.9.0.zip`, built from the release candidate): unpacked
into an empty folder and run as a fresh install. It contains no `config.php`, no stored data and no key or
real password. Its `public/` folder is identical, file for file, to the tested one. Version 1.9.0, service-worker
cache `mas-v1.9.0`. API smoke test passed (sign-in, streamed answer, duplicate refused, CSRF, image type,
sign-out); basic tablet suite 24/24; iPad redesign suite 10/10.

Earlier full runs during this QA pass (before the last fixes) are summarised under "Intermittent failures"
below; every failure in them was investigated, and the final run above is the one that counts.

## Device and browser compatibility (emulated)

Every profile ran the same sweep (`tests/e2e-sweep.cjs`, 6 steps):
1. home, library and a document: open, AI Pen answer, Note Pen stroke, Compare, search, notes;
2. Ask AI: a typed question answered; the handwriting area opens; split screen or full screen as the device allows;
3. settings, scanner (opens, or explains why not), dark theme on every screen;
4. an audit of every screen in light and dark: no sideways scrolling, no covered or off-screen control,
   no clipped Khmer text, touch targets checked;
5. (in-app / PWA profiles) the in-app note, standalone display;
6. no JavaScript errors.

| Group | Profile (engine) | Result | Physically tested? |
|---|---|---|---|
| Samsung tablets | Galaxy Tab S9 landscape · portrait · split screen 640×800 (Chromium, Samsung Internet UA) | 6/6 · 6/6 · 6/6 | No |
| Samsung phones | Galaxy S24 portrait · landscape, Galaxy A55 (Chromium) | 6/6 · 6/6 · 6/6 | No |
| Foldables | Galaxy Z Fold 7 open · cover screen, Z Flip 7 (Chromium) | 6/6 · 6/6 · 6/6 | No |
| Other Android | Pixel 9, Moto G4 (small, older), Nexus 7 tablet (Chromium) | 6/6 · 6/6 · 6/6 | No |
| Computers | Windows Chrome 1366×768 · Windows Edge 1920×1080 · Windows Firefox · Firefox narrow · Mac Safari (Chromium / Firefox / WebKit) | 6/6 ×5 | No |
| iPad | iPad Pro 11 landscape, iPad mini portrait, iPad 7th gen landscape (WebKit) | 6/6 · 6/6 · 6/6 | No |
| iPhone | iPhone SE (1st gen), iPhone 17 Pro Max (WebKit) | 6/6 · 6/6 | No |
| Home-screen app (PWA) | iPhone 16e standalone (WebKit), Android Pixel 9 standalone (Chromium) | 6/6 · 6/6 | No |
| In-app browsers | Telegram Android · Telegram iOS · Messenger Android · Facebook iOS (no service worker) | 6/6 ×4 | No |

Not emulated at all: Samsung Internet's own engine changes (its Chromium base is emulated), older iOS
versions (WebKit here is current), Android WebView quirks of specific phone makers, keyboards of real devices.

## Every fault found in the QA pass, and what was done

All were found by tests in this pass and fixed; each fix was re-tested.

| # | Area | Fault (how it showed) | Fix |
|---|---|---|---|
| 1 | Library | Opening a saved document while storage refused writes showed "could not open" although it had opened (found under load in the meeting suite) | The "last opened" bookkeeping no longer fails the opening |
| 2 | Sign-in | A password typed while the app was still starting could be wiped (scanner suite under load) | Button disabled until the app is ready; the first typed value is kept |
| 3 | Firefox | Library never appeared on some machines: the storage-permission question could wait forever | Waits at most 4 s |
| 4 | Ask AI | Double-tap on Send = Send + Stop: the answer was discarded (new AI robustness suite) | Stop ignored for 0.8 s after sending |
| 5 | AI answers | Silent server reported as "connection interrupted" after 40 s instead of "took too long" | Opening padding no longer counts as an answer; 45 s "too slow" message |
| 6 | Documents | Word file could place a `javascript:` link in the page (blocked by CSP, but present) | Sanitiser for all converted documents |
| 7 | Documents | ODT style values and picture names written into the page unchecked | Whitelisted |
| 8 | Documents | Empty file opened as a blank page | Clear "file is empty" message |
| 9 | Notes (iPhone) | Editor squeezed to one line | At least three lines on tall phones |
| 10 | Notes (phones) | Tools and export buttons squeezed or scrolled away | Fixed rows; the sheet scrolls |
| 11 | Answer cards | Quote cut mid-line; very long web addresses widened the panel | Line clamp; long words wrap |
| 12 | Pen bar (iPad) | Overlapped the side panel while Ask AI widened | Repositioned immediately |
| 13 | Pen bar | Visible above the full-screen panel | Hidden whenever the document is hidden |
| 14 | Pen bar | Covered document text at the page edge | A strip beside the page is kept free |
| 15 | iPad mini portrait | Ask AI writing area partly below the screen | Panel height for Ask AI on portrait tablets |
| 16 | Galaxy S24 landscape | Writing area did not fit | Full panel and full-screen writing area on short screens |
| 17 | Full-screen writing | Appeared under the toolbar | Stacking fixed |
| 18 | Scanner | "Try again" covered on short screens | Scrolls |
| 19 | Small phones | Favourite star overlapped titles in the grid | Star moved before the title |
| 20 | Pen bar | Grip and fold buttons too small (under 36 px) | 36 px |
| 21 | Tablets | Compare bar too wide beside the pen bar; toolbar labels missing at 900–1240 px | Width limit; labels shown |
| 22 | Theme | "Automatic" theme could miss a device change made while the app was in the background | Checked again when the app returns to the screen |
| 23 | Speed | Glass blur repaint on Ask AI opening | Blur 12 px, one re-layout, frame-rate-aware "automatic" effects |

Intermittent failures were investigated, not rerun away:
- the "could not open" dialog (#1) and the wiped password (#2) were reproduced at 6× CPU slowdown and
  root-caused before fixing;
- the iPad design suite failed once in the run before the final one: the test looked at the sign-in screen
  before the app had decided that a remembered session opens directly (a test race made visible by fix #2;
  the app was ready in 140–330 ms in 12 reloads). The test now waits for that decision;
- the automatic-theme check failed intermittently on iPad (WebKit). Investigation: WebKit delivers an emulated
  device colour change to the page a moment later (5–50 ms idle, about 0.1 s with a document open, more under
  load). The test switched the device to dark and straight back to light before the first change had arrived,
  so WebKit saw no change at all — something a real device cannot do. The test now waits until each change has
  reached the page. On the way, one of my own fixes (keeping a stored query for the theme) made the app read a
  stale value in WebKit; it was reverted to a fresh query, and fix #22 (re-check when the app returns to the
  screen) was kept.

### Tests that were changed, and why (none was weakened)
- `e2e-design-v19.cjs`, `e2e-update-scenarios.cjs`, `e2e-upgrade-matrix.cjs`: wait for the app's sign-in
  decision before checking the sign-in screen (see above). The checks themselves are unchanged.
- `e2e-design-v19.cjs`: waits until each emulated device colour change has reached the page, and up to 5 s for
  the automatic theme instead of a fixed 200 ms; the expected result is unchanged.
- `e2e-design-v19.cjs`: waits for the first page to be drawn before checking its colours in dark mode, instead
  of a fixed 0.5 s (under the four-lane load the page was not yet drawn: "no canvas"; theme switching was
  checked not to clear the page).
- `e2e-pen.cjs` (streaming step): switches mode inside the page so the precondition cannot race the mock answer.
- `e2e-v13.cjs` (Note Pen eraser): the test's eraser line is 2 % of the page area's height instead of 4 %;
  with the floating toolbar the page area is slightly shorter and the longer line also touched a stroke below it.
- `e2e-robustness.cjs`: the long Khmer file name is passed as file data, because Playwright in this
  container cannot pass non-Latin file paths; the app's handling of the name is what is tested.
- `e2e-ai-robustness.cjs` runs PHP's built-in server with 4 workers: it otherwise handles one request at a
  time, so a Retry queued behind the stalled request's 60 s server timeout, which cannot happen on the real host.
- `tests/mock-anthropic.mjs`: new test-only modes (hang, stall, slow), switched by a file.
- `e2e-upgrade-v182.cjs` was replaced by the wider `e2e-upgrade-matrix.cjs`.

## Data preservation, updates and roll-back

| Scenario | How tested | Result |
|---|---|---|
| Direct upgrade from **v1.6.0, v1.7.0, v1.8.0, v1.8.2** to v1.9.0 on the same address with real saved data (encrypted document, handwriting, AI answer, notes, conversation where the version has it), then **roll-back** to each | `e2e-upgrade-matrix.cjs`: server files switched underneath the browser (like swapping folders in cPanel); Chrome with service worker and a Telegram-style browser without | **25/25** (all four versions, both browsers: data identical, 0 AI requests; roll-back identical) |
| Upgrade from **v1.8.1** | — | **Not tested**: the v1.8.1 package is not archived. v1.8.1 differs from v1.8.2 only in the in-app-browser handling of the update keeper; both v1.8.0 and v1.8.2 pass. |
| Update arriving **during a meeting** | `e2e-update-scenarios.cjs` | never reloads the open document; applied at the next lock, all work kept |
| **Interrupted** update (a file fails) | same | the app keeps working or says plainly what happened; "Try again" completes it |
| **Old cached HTML** with new scripts, no service worker | same | starts and signs in |
| **Browser restart**, and restart **offline** | same | documents and settings survive; offline opens the saved document |
| Users never asked to clear storage or reinstall | all of the above | no step needed it |

## Security review

| Area | What was checked | Result |
|---|---|---|
| Backend changes | `git diff` v1.8.2 → v1.9.0 of `app/` and `public/api/` | only the version number |
| Sign-in, sessions, CSRF, rate limits, budget, uploads, logs | `tests/security.sh` | **68/68** |
| API key | searched `public/`, the preview and the package for any key or the password | none |
| XSS in new code | home "continue" card, library badges and rows | every value escaped; class names from a fixed set |
| Damaged and hostile documents | new `e2e-malformed.cjs`: random bytes, empty, truncated, garbage after a PDF header, a program renamed .pdf, password-protected PDF, hostile TXT/RTF/ODT/Word | **12/12** Chromium and WebKit; faults #6–#8 fixed |
| PDF.js | `isEvalSupported: false`, `enableXfa: false` | unchanged |
| CSP | scripts only from the app, no inline/eval, images only self/data/blob, no frames, forms only to the app | unchanged |

Nothing was weakened. Known limitation (unchanged from v1.8): when Claude stops sending in the middle of an
answer, the server side of that request waits up to the configured 60 s timeout (and the SDK's retries before
any text) before it ends; the app itself gives up after 40–45 s and offers Retry. On shared hosting this holds
one PHP process for that time.

## AI behaviour under failure (simulated AI only)

`e2e-ai-robustness.cjs` (Galaxy Tab S4 Chromium and iPad WebKit) plus the earlier Ask AI and security suites:

| Case | Result |
|---|---|
| Double-tap Send | one request, one answer (fault #4 fixed) |
| Stop during an answer | partial answer kept |
| Slow answer (a piece every 3 s) | completes; the app stays usable meanwhile |
| Answer stops half-way | "connection interrupted" + Retry after 40 s; Retry gives a full answer |
| Server never answers | "took too long" + Retry after 45 s (fault #5 fixed); Retry gives a full answer |
| Offline when sending; 502; 429 rate limit | message + Retry; kept (Ask AI suite) |
| 401 key rejected; 529 overloaded; refusal; daily budget; per-minute limit | mapped to clear messages (security suite) |
| Duplicate comparison within 15 s | refused, no double charge |

## Performance compared with v1.8.2 (emulated)

Same machine, same 121-page Khmer PDF, Galaxy Tab S4 profile, medians of 3 runs (`tests/perf-ui.cjs`,
results in `tests/perf/`). "4× slower CPU" stands in for an older tablet; real devices will differ.

| Measure | v1.8.2 | v1.9.0 | v1.8.2, 4× slower CPU | v1.9.0, 4× slower CPU |
|---|---|---|---|---|
| Start to sign-in screen | 155 ms | 163 ms | 368 ms | 406 ms |
| Open the 121-page PDF, first page shown | 247 ms | 242 ms | 687 ms | 635 ms |
| Scrolling: average frame | 30 ms | 22 ms | 137 ms | 110 ms |
| Scrolling: slowest 5 % of frames | 52 ms | 40 ms | 233 ms | 188 ms |
| Five page jumps | 460 ms | 406 ms | 930 ms | 738 ms |
| Switching panel tabs | 36 ms | 39 ms | 162 ms | 335 ms |
| Memory (JS heap) | 26 MB | 27 MB | 19 MB | 19 MB |
| Downloaded on first start | 1262 KB, 35 requests | 1306 KB, 35 requests | | |

Tab switching on a slow CPU is slower because opening «សួរ AI» now widens the panel (the approved split
screen) and the document re-fits. With Ask AI kept at the normal width it is 142–151 ms, same as v1.8.2.
The blur is not the cause (tested with effects off). Long sessions: the 240-cycle endurance run ended
with heap 18 → 13 MB, no growth in canvases, every note entry saved; 20 openings of the same 4 documents
kept memory and page elements bounded (robustness suite).

## Known limitations and what is still unverified
- **Physical hardware**: none tested. S Pen and Apple Pencil pressure, palm rejection, hover and the feel of
  ink are only emulated.
- **Real Claude API**: not called for v1.9.0.
- **Real Telegram / Facebook / Messenger apps**: only emulated by user agent.
- **Live hosting**: caching, HTTPS and LiteSpeed/Apache behaviour of chandyhack.com not tested.
- **Upgrade from v1.8.1**: not tested (package not archived).
- **Older iOS / Android versions**: the engines here are current; very old Safari may lack features (the app
  falls back to solid surfaces without backdrop blur).
- Opening «សួរ AI» re-fits the document (split screen); on slow tablets this takes about 0.3 s.
- When the pen bar is docked at the bottom of the page (it is draggable), it lies over the lowest strip of
  the page view; side docking keeps a free strip instead.
- Document thumbnails are drawn sketches with a type badge, not real page images.
- The glass effect's real GPU cost on old tablets is unknown; "automatic" switches to simple surfaces when
  idle frames are slow, and ⚙ → បែបផែនរូបភាព → សាមញ្ញ forces it.

## Physical-device checklist (please do before approving deployment)
On each device, open the preview or a test copy of the site (not the live site) and tick:

1. **Samsung tablet with S Pen** (landscape, portrait, split screen with another app):
   - [ ] home shortcuts, library grid ⇄ list, continue card;
   - [ ] AI Pen: circle a paragraph → answer; underline → answer;
   - [ ] Note Pen: write with the hand resting on the screen (palm rejection), colours, eraser, undo;
   - [ ] S Pen side button shortcut;
   - [ ] the pen bar never covers text you need; drag it to each side;
   - [ ] Ask AI: split screen, drag the divider, handwrite a question, Send, Stop.
2. **iPad with Apple Pencil**: same as 1; also rotate during an answer.
3. **Galaxy phone and a foldable** (open and closed): home, reader, notes (three lines visible), Ask AI full screen.
4. **iPhone** (an older one if available, e.g. SE): same as 3; Add to Home Screen and open from the icon.
5. **Windows and Mac computer** (Chrome, Edge, Safari, Firefox): sign in, open a Word file and a PDF, notes export.
6. **Telegram, Facebook, Messenger**: send yourself the link, open it inside each app; sign in; open a document.
7. **Light ⇄ dark** (⚙ → ពណ៌ផ្ទៃ, and "automatic" with the device's own dark mode): nothing moves; PDF colours unchanged.
8. **Slow device feel**: if scrolling or the panel feels slow, set ⚙ → បែបផែនរូបភាព → សាមញ្ញ and compare.
9. **One real AI answer** on the test copy, only with an authorised document, to confirm the timing fix shows answers normally.
10. **Update**: with v1.8.2 open on a device, switch the test copy to v1.9.0; the update bar appears, applied at the next lock; data kept.

## Read this first: three kinds of testing (v1.8.0)

| Kind | What it means | Done for v1.8? |
|---|---|---|
| **Emulated** | Chromium / WebKit with a device profile (Galaxy Tab S4, iPad Pro 11, iPhone 15), pen and finger produced as synthetic pointer events, the app talking to a local **mock** of the Claude API that returns canned text | **Yes — everything below** |
| **Real AI** | The real Claude API answering real questions and reading real handwriting | **No.** No request was made to Anthropic for v1.8. |
| **Physical handwriting** | A person writing Khmer with an S Pen, Apple Pencil or finger on a real screen | **No.** |

What this means in practice: the tests prove the *plumbing* — what is sent and when, that nothing is
sent early, that references cannot be invented by the display, that conversations are saved,
restored, encrypted, and that older data still opens. They say **nothing** about how accurately
Claude reads Khmer handwriting, how good the answers are, or how the writing area feels under a real
pen. The mock "reads" every handwriting image as the same fixed sentence. docs/ASK-AI-CHECKLIST.md
is the list for the real device and the real API.

## v1.8.0 summary (2 Dec 2026)
v1.7.0 was backed up first: `dist/archive/pdf-meeting-assistant-v1.7.0.zip`,
`dist/archive/meeting-assistant-preview-v1.7.html`, git tag `v1.7.0` (local). **The live site was
not touched**; I have no access to it. Its own backup (config and storage folders) is step 1 of the
update instructions in INSTALL.md.

| Suite | Engine / profile | Result |
|---|---|---|
| **New** Ask AI + handwritten questions (`tests/e2e-chat.cjs`) | Chromium · Galaxy Tab S4 / WebKit · iPad Pro 11 landscape / WebKit · iPhone 15 | **31/31** / **31/31** / **31/31** |
| **New** compatibility with the released v1.7.0 package, both directions (`tests/e2e-compat-v17.cjs`) | Chromium, two app servers | **6/6** |
| **New** preview: Ask AI and the writing area (`preview/test-preview-v18.cjs`) | WebKit iPad + WebKit iPhone + Chromium Galaxy Tab | **15/15** |
| Security (22 new checks for `chat.php` and `handwriting.php`) · API smoke | PHP | **68/68** · all pass |
| Unit tests (gestures, index + outline, annotations, scan processing, ink) | Node | **53/53** |
| Regression v1.0/1.1: Android tablet · iPhone 15, SE, 15 Pro Max | Chromium / WebKit | **24/24** · **13/13** each |
| Regression v1.2: search & navigation | Chromium tablet / WebKit iPhone | **15/15** / **15/15** |
| Regression v1.3: Android input, Note Pen, notes, layouts, document types | Chromium / WebKit | **52/52** / **28/28** |
| Regression v1.4: scanner (simulated camera) | Chromium / WebKit | **25/25** / **2/2** |
| Regression v1.5: encrypted vault · meeting simulation + data-loss cases · library on iPad/iPhone · endurance | Chromium / WebKit | **11/11** / **11/11** · **24/24** · **12/12** · **PASS** |
| Regression v1.6: table of contents · Compare mode | Chromium / WebKit iPhone / WebKit iPad | **20/20** / **20/20** · **24/24** / **24/24** / **24/24** |
| Regression v1.7: pen engine, palm rejection, confirmation · compatibility with v1.6.0 | Chromium / WebKit iPad portrait / landscape · Chromium | **25/25** / **25/25** / **24/25, then 25/25 on rerun** · **5/5** |
| Preview suites (v1.0–v1.7) on the v1.8 preview | WebKit / Chromium | **14/14 · 8/8 · 22/22 · 10/10 · 8/8 · 11/11 · 11/11** |

How the final run was done: the suites up to Compare ran in one pass of `tests/run-all.sh`; that pass
was interrupted, and the remaining suites (pen, both compatibility tests, Ask AI on three profiles,
security, API smoke) were run straight afterwards on the same code, each on a freshly started test
server.

### What did not pass first time in the final run (stated plainly)
- **Pen suite, iPad Pro 11 landscape (WebKit): 24/25.** The step "Compare: … B (uncertain) is
  confirmed" timed out waiting for the confirmation prompt. The same suite passed 25/25 on the
  Galaxy Tab and iPad-portrait profiles in the same run, and 25/25 on this profile when run again
  immediately afterwards. I could not reproduce it and did not change any code for it; I am treating
  it as a timing problem of the emulated run, but it is one more reason to try Compare with a real
  pen (docs/STYLUS-CHECKLIST.md, section D).
- During development the Ask AI suite failed several times before the faults listed below were
  fixed; one iPhone run failed only because I had not restarted the test server and its
  per-minute request limit was still counting the previous run.

### Ask AI suite — what each requested case showed (same 31 steps on all three profiles)
| Requested test | What the emulated test showed |
|---|---|
| Khmer and English typed questions | Khmer question answered; English follow-up sent with the earlier turns as history (user, assistant, user) |
| No request while typing / writing / erasing | 0 requests during typing and editing; 0 during finger writing, pen writing, undo, redo, eraser, clear (checked in the browser and in the mock's log) |
| Handwritten questions, pen | 5 synthetic pen strokes: pressure gives 25 distinct line widths; undo, redo, eraser, clear + undo |
| Finger | A finger writes when no stylus is in use |
| Palm rejection | A wide contact and a stray finger right after pen use leave no ink in the writing area |
| Multi-line | Writing near the bottom grows the area; full-screen writing keeps all ink; controls stay reachable |
| Transcription and correction (workflow B) | **បម្លែងជាអក្សរ** = exactly one reading request; text appears editable with `[?]` and a warning; nothing is answered yet; the corrected text is then sent as text only |
| Direct handwritten question (workflow A) | **ផ្ញើសំណួរ** = exactly one request carrying one image; the "read as" line is moved under the handwriting and flagged as unclear; the answer no longer contains it |
| Unreadable handwriting | A "cannot read" reply shows the Khmer message, keeps the ink, puts nothing in the text box |
| Document-aware questions | Consent asked once (declining sends nothing); 8 passages (3,650 characters of a 6,240-character document) + title + outline sent; a handwritten document question is read first, then searched (2 requests, image only in the first) |
| Selected passage / compared passages | **សួរបន្ត** on an answer card sends exactly that passage as [1]; a follow-up reuses it; on a comparison card A and B are sent as [1] and [2] |
| General questions | With a document open, the request contains no title, passage or outline (and the server strips them even if a client sends them — security suite) |
| Clickable references | Two real references become buttons with the page; the mock's invented `[99]` is not shown; tapping goes to the page and highlights the paragraph; the general-knowledge paragraph is labelled |
| Quick actions | The four standard actions are offered; "Compare" only when two passages are in play; one tap = one request |
| Copy / add to notes | Works, 0 requests (clipboard readable only in Chromium automation) |
| Offline | Typed question kept with a Khmer message, 0 requests, Retry answers it later; handwriting is not cleared when sending fails |
| API failures | Server error and rate limit give a Khmer message with Retry; failed turns are not stored; Stop keeps the partial answer |
| Saved conversation restoration | After closing and reopening: general conversation (14 messages) and document conversation (12) restored with **0 AI requests**; references still navigate; stored data contains no readable conversation text (encrypted); only a small thumbnail of the handwriting is kept |
| Continue an earlier discussion | Follow-up carries a bounded history; consent not asked again; old reference numbers are not replayed |
| New / list / export / delete | Work; delete asks for confirmation |
| Lock | Nothing can be sent while locked |
| iPad, iPhone, Samsung layouts | No sideways scrolling, controls at least 36 px, no clipped labels, writing area at least 240×150 px with the conversation still visible; phones show the conversation full screen |
| Compatibility with existing saved documents | A document annotated and backed up in the released v1.7.0 (and v1.6.0) restores with identical handwriting, answers, comparison, bookmark, notes; old answer cards gain **សួរបន្ត**; a v1.8 backup restores with its conversations; v1.7.0 opens a v1.8 backup (conversations ignored) |

### Local Khmer handwriting recognition — what was investigated
- **In the browser:** the only web standard is the Handwriting Recognition API
  (`navigator.createHandwritingRecognizer`), a Chromium feature. Safari (iPad, iPhone) does not have
  it, and it only returns a recogniser for languages the device's system provides. The app asks for
  a Khmer recogniser at run time and uses it if one is offered; I could not confirm any tablet where
  one is, and the emulated browsers offer none. Treat on-device recognition as **not available**.
- **Bundled OCR** (for example Tesseract's Khmer model) is trained on printed text, not handwriting,
  and would add a large download; not used.
- **System keyboards** with a handwriting mode type straight into the **វាយអក្សរ** box at no AI cost
  if the device has one for Khmer. Whether his keyboard does was not confirmed — line 6 of the
  checklist is the place to try it.
- So v1.8 relies on the existing Claude vision API to read handwriting, with instructions to mark
  unclear words and never guess. **Its real accuracy on Khmer handwriting is unmeasured.**

### Faults found by testing and fixed
- An answer cut short with **Stop** stayed on screen but was not saved.
- On phones the conversation was squeezed into the half-height panel; it now takes the screen.
- With the "no internet" bar showing on a short phone, the Send button under the writing area was
  pushed partly off screen.
- The writing area opened at its minimum height because its size was computed while hidden.
- Declining consent for a handwritten document question lost the handwriting.
- Reference buttons were too small to tap comfortably (now 36 px high).

### Known limitations of v1.8
- Handwriting accuracy, answer quality and real cost per question are unknown until tried with the
  real API (checklist sections B and E).
- A handwritten question about the **whole document** costs two requests (read, then answer).
- Whole-document questions find passages by words. A question that uses different words from the
  document may get weak passages; the answer then says the excerpts do not cover it. Scanned pages
  are searchable only after they have been read by AI.
- The mock always returns well-formed answers. If the real model omits the "read as" first line,
  the handwritten question is still answered but shows only the handwriting thumbnail.
- General conversations are saved only when the encrypted library is switched on (as with documents).
- A conversation keeps the last 8 turns as context; older turns stay visible but are not re-sent.
- Tags `v1.6.0`, `v1.7.0`, `v1.8.0` exist only in my working copy; the branch carries the commits.

## Read this first: emulated versus physical
**No physical device was used for anything in this report.** Every test ran in a cloud container with emulated browsers (Playwright Chromium with Samsung tablet and phone profiles, Playwright WebKit with iPad and iPhone profiles) and a mock Claude API.

| In the tables below | What it really was |
|---|---|
| "S Pen", "Apple Pencil", "stylus" | A scripted pointer event of type `pen` with a pressure, tilt and button value chosen by the test |
| "finger", "palm", "resting hand" | A scripted pointer event of type `touch` with a contact size chosen by the test (palm = 70–85 px) |
| "Samsung tablet / phone", "iPad", "iPhone" | Screen size, pixel ratio and user-agent of that device in an emulated browser |
| "Samsung Internet" | The Samsung Internet user-agent string on Chromium — not the Samsung browser |
| "Installed PWA" | The same page with its service worker; no home-screen installation took place |
| "Older tablet" | The emulated browser with its processor slowed 4× |

**Therefore unverified, and to be checked with docs/STYLUS-CHECKLIST.md before v1.7 goes live:**
- How the ink feels: latency, smoothness and accuracy under a real pen tip.
- Whether a real S Pen / Apple Pencil reports pressure, tilt, hover, eraser end and side button to the browser at all (the app shows what it receives in ⚙ → ការកំណត់ប៊ិច). Apple Pencil double-tap is not available to web pages and was not implemented.
- Whether real palms look like the scripted ones (contact size, timing, how they move), and whether the three palm-rejection levels are tuned well.
- Whether the gesture confirmation appears too often or too rarely for his way of marking.
- "Fastest ink (experimental)" and predicted points on real hardware; high-refresh-rate displays.
- Real browser differences: Samsung Internet, Safari on iPadOS, the installed app.
- The live Claude API and the GoDaddy host (unchanged from v1.6: v1.7 changes no server endpoint).

## v1.7.0 summary (1 Dec 2026)
v1.6.0 was backed up first: git tag `v1.6.0`, `dist/archive/pdf-meeting-assistant-v1.6.0.zip`, `dist/archive/meeting-assistant-preview-v1.6.html`. **The live site was not touched**; I have no access to it, and its own backup (config and storage folders) is step 1 of the update notes in INSTALL.md. After the code was frozen every suite ran once more, one after another (`tests/run-all.sh`).

| Suite | Engine / profile | Result |
|---|---|---|
| **New** pen engine, palm rejection, confirmation, toolbar, settings (`tests/e2e-pen.cjs`) | Chromium · Galaxy Tab S4 / WebKit · iPad Pro 11 portrait / WebKit · iPad Pro 11 landscape | **25/25** / **25/25** / **25/25** |
| **New** compatibility with the released v1.6.0 package, both directions (`tests/e2e-compat-v16.cjs`) | Chromium, two app servers | **5/5** |
| **New** ink engine unit tests (`tests/unit/ink.test.mjs`) | Node | **11/11** |
| **New** gesture corpus, 2,114 synthetic gestures (`tests/gesture-corpus.mjs`) | Node | 86.8 % → **97.3 %** exact; see GESTURE-ACCURACY.md |
| **New** drawing measurements v1.6 vs v1.7 (`tests/perf-ink.cjs`) | Chromium, normal and 4× slower CPU | see DRAWING-PERFORMANCE.md |
| **New** preview: pen engine (`preview/test-preview-v17.cjs`) | WebKit iPad Pro 11 + Chromium Galaxy Tab S4 | **11/11** |
| All unit tests (gestures, index + outline, annotations, scan processing, ink) | Node | **53/53** |
| Regression v1.0/1.1: Android tablet · iPhone 15, SE, 15 Pro Max | Chromium / WebKit | **24/24** · **13/13** each |
| Regression v1.2: search & navigation | Chromium tablet / WebKit iPhone | **15/15** / **15/15** |
| Regression v1.3: Android input (Pixel 7, Galaxy S9+, S-Pen phone, Galaxy Tab S4), Note Pen, notes, layouts, document types | Chromium / WebKit | **52/52** / **28/28** |
| Regression v1.4: scanner (simulated camera) | Chromium / WebKit | **25/25** / **2/2** |
| Regression v1.5: encrypted vault · meeting simulation + data-loss cases · library on iPad/iPhone · endurance | Chromium / WebKit | **11/11** / **11/11** · **24/24** · **12/12** · **PASS** (240 cycles, all strokes and 80 note entries present) |
| Regression v1.6: table of contents · Compare mode | Chromium / WebKit iPhone / WebKit iPad | **20/20** / **20/20** · **24/24** / **24/24** / **24/24** |
| Security · API smoke | PHP | **48/48** · all pass |
| Preview suites (v1.0–v1.6) on the v1.7 preview | WebKit / Chromium | **14/14 · 8/8 · 22/22 · 10/10 · 8/8 · 11/11** |

### What did not pass first time in the final run (stated plainly)
The full run after the code freeze ended with these failures; **the application code was not changed afterwards**, only the tests below, and the affected suites were run again:
- **Meeting simulation 16/24, Compare 22/24 on each of the three profiles**: these tests drew with a *finger* one or two seconds after drawing with the *pen*. In v1.7 a finger only scrolls for 2.5 s after stylus use, so the finger mark was (correctly) not drawn and the test waited for an answer that never came; later steps failed in its wake. Waits of 2.8 s were added. Re-run: meeting **24/24** (three consecutive runs), Compare **24/24 × 3**.
- **Pen suite, iPad landscape 24/25**: the test tapped the fold button within 60 ms of ending a drag (the toolbar ignores taps for 60 ms after a drag); then, on the re-run, 1/25 because sign-in was refused. Cause of the refusal: the meeting suite enters wrong passwords on purpose, I had run it four times in a row, and the server's global failed-login throttle (10 failures) blocked sign-ins for a while — the app's own brute-force protection, on the shared test server. On a fresh server: **25/25**.
- One earlier meeting-simulation run stopped at a toolbar button that could not be tapped; it did not recur in three further runs. It happened in the same period of repeated runs; I could not prove the throttle was the cause, so treat it as **one unexplained intermittent failure in four runs**.
This means the behaviour change is real for anyone who alternates pen and finger quickly: **after using the pen, a finger cannot draw for 2.5 s** (1 s on "ទាប"). It scrolls and zooms immediately.

### The deployment ZIP itself
`dist/pdf-meeting-assistant-v1.7.0.zip` was unpacked into an empty folder and served from there (not from the working copy): version 1.7.0, new scripts present, protected paths refused, no `config.php` and an empty `storage/` in the package. The complete pen suite was then run against that unpacked package: **25/25**.

### Older tests that were changed, and why
- **All older suites now tap "✓" automatically when the new confirmation prompt appears.** Several of them draw marks at fixed screen positions that happen to fall between lines or on empty areas; v1.7 asks before sending such marks. The prompt itself is tested in the new suite.
- `e2e.cjs`: the wait for "finger draws again after the pen" is 2.8 s instead of 0.8 s (new palm timing); the Undo test dismisses a pending prompt first.
- `e2e-v13.cjs`: same 2.8 s wait; a 1.1 s pause between a finger stroke and a pen stroke (otherwise the finger stroke is, correctly, retracted as a palm).
- Preview tests: file name and version text.
No assertion about saved data, security, AI requests or document handling was weakened.

### Pen suite — what each requested case showed (tablet profile; same on both iPad profiles)
| Case | Result |
|---|---|
| Every input sample used | 61 samples delivered as coalesced events → 61 stroke points |
| Pressure | Soft pen: width ×0.8 at light pressure → ×1.4 at firm pressure (60 % sensitivity); ballpoint even; fountain pen ×0.8–×1.3 with direction |
| Immediate ink | Ink present along the whole stroke while the pen is still down; 0 page redraws during the stroke |
| Zoom, rotation | Ink found under the same page point at 100 %, 180 %, 70 %, after rotating and back; stored coordinates unchanged |
| Highlighter, undo/redo, erasers | Stroke eraser removed 3 strokes before the pen lifted, 1 undo restored them; precise eraser cut 1 stroke into 2, undo restored it |
| Favourite pens | Stored by press-and-hold, restored by a tap |
| Hand resting during and just after a stroke | 1 stylus stroke kept, 3 contacts ignored, 0 px scroll, zoom unchanged |
| Hand lands before the pen | Pen stroke complete and uninterrupted; the hand's stroke discarded; a finger scribble 0.3 s before the pen retracted, no undo step left |
| Finger navigation | ±6 px wobble ignored; a swipe scrolled; a two-finger pinch zoomed; no ink from either |
| Automatic / Finger / Stylus only | All three behave as described; in Automatic a finger is blocked from drawing 0.9 s after the pen and draws again after 2.8 s |
| Stylus buttons, hover | Eraser end (buttons 32) and side button (buttons 2) erase; side button writes when the option is off; hover ring shown — **as synthetic events only** |
| Clear circle | Sent at once, 1 request, raw unsmoothed stroke used for recognition |
| Unfinished circle, three-stroke circle | Intended line selected in both |
| Line drawn through the text | Preview with reasons; 0 requests during 1.2 s of waiting; wider / as drawn change the selection; ✓ → exactly 1 request |
| Cancel, Undo, mode change on a preview | 0 requests |
| Finger mark while a stylus is in use | Asked first, 0 requests; the same mark by pen → 1 request |
| Compare | A 70 px palm and a small touch right after A did not become B; A unchanged through zoom and page change; B confirmed; exactly 1 comparison request; marks a/b on the right pages |
| Floating toolbar | 7 actions; fades while drawing; dragged to the left edge; folded to one button; position and state kept after reload; can be switched off |
| Pen settings | Balanced by default (650 ms, 12 %, normal); Fast 420 ms / 0 % / low; Precision 950 ms / 25 % / high; custom values and hand kept after restart |
| Practice area | Handwriting and a recognised circle with no document open and 0 network requests; the device list shows pressure ✓ after practising |
| Saving | New strokes with width data byte-identical after reopening; a stroke in the v1.6 format loads and draws; saved state keeps all v1.6 fields |
| 1,500 strokes on a page | One more stroke drawn and committed in about 20–30 ms; saved |
| Writing while an answer streams | 6 strokes kept; answer completed |
| Scanned document, 219-page document | Handwriting and marking work; canvas memory stays bounded |

### Compatibility with real v1.6 data
The released v1.6.0 package was started next to v1.7. A document was annotated in v1.6 (5 strokes incl. highlighter, an AI answer, a comparison, a bookmark, a renamed heading, notes) and backed up there. **v1.7 restored that backup**: handwriting byte-identical and drawn, everything else present, 0 AI requests. v1.7 then added a pressure stroke and a fountain-pen stroke and made its own backup. **v1.6.0 restored the v1.7 backup** and showed all 7 strokes and everything else (roll-back works; the new strokes appear with an even width there). The v1.5 vault, meeting and library suites also pass unchanged.

### Faults found by testing and fixed
1. First curve method pulled sparse strokes inward (shape error rose from 1.1 to 2.3 px) → replaced by curves through the samples (0.99 px).
2. Page-sized overlay canvas made writing slower on the slow-CPU profile (47 → 64 ms per frame) → small pen-tip overlay and automatic resolution step-down (40 ms).
3. A line drawn through a row of text was confidently assigned to the row above → now asks first.
4. A very flat loop drawn in three strokes was read as underlines; a short hook with ends close together counted as a closed circle → fixed in the recogniser.
5. The short last line of a paragraph fell out of circles that rounded the corner → included.
6. Phones: palette plus toolbar covered too much of the page → toolbar starts folded there; favourites hidden under 480 px.
7. Found while preparing this release: the v1.6 package smoke test had served the working copy instead of the unpacked ZIP (the test router points at its own folder). The v1.7 smoke test and the v1.6 comparison server copy the router into the unpacked package.

### Known limitations of v1.7
1. **Unverified on hardware** — everything under "Read this first".
2. A web app cannot reach the system-level pen pipeline that Samsung Notes and Goodnotes use. Ink is drawn when the browser delivers the event; a small gap between pen tip and ink at speed is to be expected and depends on the device and browser.
3. Palm rejection relies on what the browser reports. Devices that report no contact size are judged by timing only. A palm that touches long after the pen was last near the screen (beyond the level's window) with a finger-sized contact is treated as a finger: in Note Pen it draws, in AI Pen it is asked about first.
4. After stylus use a finger cannot draw for 1 / 2.5 / 6 s (low / normal / high). This is deliberate; it is a wait, not a switch-off.
5. Pressure needs a pen that reports it; otherwise the soft and fountain pens vary with writing speed. Tilt is optional and only affects the soft pen.
6. Stylus eraser end, side button and hover work only if the browser passes them on. Apple Pencil double-tap and squeeze are not available to web apps.
7. The precise eraser cuts at stored points, so the cut edge can be up to one sample away from the eraser's rim; pieces shorter than two points disappear.
8. Smoothing above about 25 % makes the ink trail the pen visibly; the stroke always ends under the pen.
9. On slow devices the ink resolution is reduced for the session (slightly softer ink).
10. Unfinished circles remain the least reliable mark (86 % in the synthetic corpus; a third are shown for confirmation).
11. Khmer word boundaries come from the browser's word segmenter; an older browser without it falls back to spaces and syllables.
12. The floating toolbar can cover a strip of the page at the edge; it fades while a stroke is drawn, can be moved, folded or switched off.
13. The practice area uses a short fixed Khmer text; it shows how marks are understood, not how a particular document's layout behaves.
14. Favourite pens and pen settings are per device and browser (not part of the backup).
15. All v1.6 limitations remain.

---

# Testing report — v1.6.0 (Compare mode, table of contents)

## Read this first: what was and was not tested
Everything below ran in a cloud container with **emulated browsers** (Playwright Chromium with a Galaxy Tab S4 profile, Playwright WebKit with iPhone 15 and iPad Pro 11 profiles), **synthetic pen and finger events**, and a **mock Claude API** that returns a canned comparison.

**Not tested, because it was not available:**
- **The live Claude API.** No comparison has ever been produced by the real model. Whether the Khmer is natural, whether the model really refrains from inventing similarities or differences, whether it says "not comparable" when it should, how long a comparison takes and what it costs are **all unverified**. The prompt and the request were checked (both passages present, document text wrapped as reference data, six sections requested); the answer quality was not. → DEVICE-CHECKLIST §F 32–33, 39–40.
- **Real ministry documents.** Heading detection was measured on documents written for this project. → [HEADING-ACCURACY.md](HEADING-ACCURACY.md)
- **Physical devices.** No real tablet, phone, S Pen or finger. "S Pen" and "finger" in the tables mean pointer events of type `pen` and `touch`. Palm contact, pen hover, real zoom gestures while holding a selection and the on-screen feel of the bar are unverified. → DEVICE-CHECKLIST §F.
- **GoDaddy hosting.** Nothing was deployed. `api/compare.php` uses the same code path as `api/ask.php` (same streaming, limits and error handling), but has not run on the real host.

## v1.6.0 summary (1 Dec 2026)
v1.5.0 was backed up first (git tag `v1.5.0`, `dist/archive/pdf-meeting-assistant-v1.5.0.zip`, `dist/archive/meeting-assistant-preview-v1.5.html`). The code was then frozen and **every** suite was run once more, one after another, on that final code (`tests/run-all.sh`); 0 JavaScript page errors in every run.

| Suite | Engine / profile | Result |
|---|---|---|
| **New** Compare mode (`tests/e2e-compare.cjs`) | Chromium · Galaxy Tab S4 / WebKit · iPhone 15 / WebKit · iPad Pro 11 landscape | **24/24** / **24/24** / **24/24** |
| **New** table of contents + heading detection in the app (`tests/e2e-outline.cjs`) | Chromium · Galaxy Tab S4 / WebKit · iPhone 15 | **20/20** / **20/20** |
| **New** heading detector on labelled documents (`tests/outline-accuracy.mjs`, `tests/heldout-accuracy.mjs`) | Node | 5 documents, 1 683 headings: see HEADING-ACCURACY.md (incl. first-run numbers) |
| **New** preview: Compare + contents (`preview/test-preview-v16.cjs`) | WebKit iPhone 15 + Chromium Galaxy Tab S4 | **11/11** |
| Security (**10 new** checks for `api/compare.php`) · API smoke | PHP | **48/48** · all pass |
| Unit tests (gestures, index + outline, annotations, scan processing) | Node | **42/42** |
| Regression v1.0/1.1: Android tablet · iPhone 15, SE, 15 Pro Max | Chromium / WebKit | **24/24** · **13/13** each |
| Regression v1.2: search & navigation | Chromium tablet / WebKit iPhone | **15/15** / **15/15** |
| Regression v1.3: Android input, Note Pen, notes, layouts, all document types | Chromium / WebKit | **52/52** / **28/28** |
| Regression v1.4: scanner (simulated camera) | Chromium / WebKit | **25/25** / **2/2** |
| Regression v1.5: encrypted vault | Chromium / WebKit iPad | **11/11** / **11/11** |
| Regression v1.5: 20-step meeting simulation + data-loss cases | Chromium · Galaxy Tab S4 | **24/24** |
| Regression v1.5: library on iPad / iPhone engine | WebKit | **12/12** |
| Regression v1.5: endurance (240 cycles) | Chromium | **PASS** — heap 18 → 15 MB, all 240 strokes and 80 note entries present, slowest save 200 ms |
| Regression: earlier preview suites on the v1.6 preview | WebKit / Chromium | **14/14 · 8/8 · 22/22 · 10/10 · 8/8** |

Two old tests were edited because what they check changed on purpose: the contents panel has new markup (one selector in `e2e-search.cjs`), and the preview notice now says v1.6.0.

### Compare mode — what each requested case showed
| Case | Result (tablet profile; same on the iPhone and iPad profiles unless noted) |
|---|---|
| Select A only | Blue highlight + "A" badge; bar shows **ជ្រើសរើសខ្លឹមសារ B**; **0 requests** from the browser and 0 at the mock API after 1.8 s |
| A, then zoom, jump to page 4, local search, open a result, then select B | A unchanged throughout; B red + "B"; **exactly 1 request** |
| What that one request contained | `<passage_a>` and `<passage_b>` with page, section heading and ≤ 1 200 / 900 characters of context each; 4 046 characters for a 6 374-character document; **no images** for text pages; comparison system prompt |
| Progress indicator | ជ្រើសរើសខ្លឹមសារ A → ជ្រើសរើសខ្លឹមសារ B → កំពុងប្រៀបធៀប… → ប្រៀបធៀបរួចរាល់ (recorded in that order) |
| Answer card | Six sections, comparison table rendered, sources "ទំព័រ ១ · ១. សេចក្តីផ្តើម" / "ទំព័រ ៣ · ៣. យន្តការអនុវត្ត" |
| Tap A / B in the bar and on the card | Jumps to page 1 / page 3; Back button offered |
| Same pair triggered again (twice) | 0 additional requests, still one card |
| Replace B only | A kept; exactly 1 new request; the earlier comparison stays in the list |
| A and B on the same page (finger, underline ×2) | 1 request |
| Same passage marked for B | Refused with a message; no request |
| Reset · Undo · Cancel | Selections cleared; nothing sent; Cancel returns to the AI Pen; finished comparisons untouched |
| ពន្យល់បន្ថែម | 1 request carrying both passages and the short answer |
| Add to notes · Copy | Notes contain both sources, both quotes and all sections (table flattened to lines); clipboard text verified on Chromium only (WebKit does not allow reading the clipboard in tests) |
| Close → reopen from the library; lock → full restart → sign in → reopen | All comparisons back with identical text; A/B highlights and strokes restored; **0 AI requests** |
| Saved-state compatibility | State version unchanged; every v1.5 field present; `comparisons` and `tocEdits` are additional optional fields. The v1.5 regression suites (vault, meeting, library) pass on v1.6 |
| Server error (simulated 503) | One attempt only; Khmer error on the card and "ប្រៀបធៀបមិនបានសម្រេច" in the bar; Retry → 1 request → done; A and B kept |
| Dropped connection (simulated; a real 45-second timeout was not waited for) | Error with Retry after at most one automatic re-attempt; selections kept |
| Offline when B is chosen | "waiting for network", 0 requests; when the network returns exactly 1 request is sent automatically |
| Scanned PDF | 1 request with **2 cropped regions** (≈ 47 KB each), labelled A and B; no full-page image; no text |
| Word (.docx) | 1 request; sources show the section headings |
| AI Pen · Note Pen · Scroll afterwards | Unchanged: AI Pen 1 `ask` request and a normal card; Note Pen 1 stroke, 0 requests; Scroll draws nothing |
| S Pen and finger | Both pointer types used for A and for B in different steps (emulated) |

Requests per full Compare run: 11 `compare` (one per comparison, retry or "explain more") and 1 `ask`. No step produced two requests for one comparison.

### Contents panel (`tests/e2e-outline.cjs`)
Document title shown; main headings bold, sub-headings indented (14 px per level); page numbers right-aligned; 0 truncated titles; collapse all 16 → 5 rows, one section 7, expand all 16; search finds a sub-heading and keeps its parent; tapping a heading puts it 12 % from the top of the view with a highlight that clears after ~2.6 s; Back returns; the highlighted current section follows scrolling; rename / hide / change level survive closing and reopening and can be restored; a PDF with bookmarks uses them (15 entries, page references validated); a scanned PDF shows no headings before consent and labelled AI headings after it (mock AI); a PDF with a garbled Khmer text layer shows no invented headings; the 219-page law shows 125 collapsed rows and jumps to មាត្រា ៦១២ on page 108.

### Bugs found and fixed while testing v1.6
1. Back button hidden behind the open contents drawer on tablets.
2. Bold cells of Word tables were listed as headings.
3. A title on several centred lines was cut to its first line; the first item of a "១- ២- ៣-" list was listed as a heading; issuing-authority, "សម្រេច" and signature lines were listed as headings in Word files (all found by the held-out document).
4. Mode labels were cut off on tablets once a fourth mode was added.
5. The index line said "០ ជំពូក · ០ មាត្រា" for documents without those words; it now counts headings.
6. With bookmarks, the contents opened fully collapsed.

Four failures during development were faults of the new tests, not of the app (a wait that did not wait for the replaced passage; network interception that the WebKit service worker bypasses; a reload that did not lock first; a security check that searched for a Khmer heading inside a stream delivered in 12-character pieces — in the final full run that check was the single failure, 47/48, and the security suite was re-run alone after correcting it, 48/48). They are fixed in the tests and noted here so the numbers above are not read as "passed first time".

### Known limitations of v1.6
1. **Comparison quality is unverified** until it is tried with the real API (see above).
2. Both passages must be in the **open document**. The saved format already records which document each side came from, but there is no screen yet for choosing a passage in a second document.
3. For text pages the comparison is made from the extracted text and context only (no image). If the Khmer text of a PDF extracts badly but is still judged readable, the comparison works from that imperfect text. Scanned and unreadable pages send the two cropped regions instead.
4. Only finished comparisons are saved. A and B chosen but not yet answered are forgotten when the document is closed.
5. Leaving Compare mode hides the blue/red marks; they return when A or B is tapped on the card.
6. On phones the Compare bar stays at the top of the page area and covers about two lines of text; scroll to bring a passage below it.
7. A comparison costs more than a single explanation (two passages in, a longer answer out). The real cost is unknown until measured; the daily and monthly budgets apply to it like to every request.
8. The rate limit (12 AI requests per minute) counts comparisons too.
9. Contents: see the limits in HEADING-ACCURACY.md. Corrections are tied to a heading's position and text; if a document is replaced by a new version, corrections for moved headings are not carried over.
10. Preview: the comparison text is produced locally from word counts and is labelled SIMULATED; AI reading of scanned pages is not available there.
11. All v1.5 limitations remain.

---

# Testing report — v1.5.0 (meeting readiness)

## Read this first: what was and was not tested
Everything below ran in a cloud container with **emulated browsers** (Playwright Chromium with Android tablet/phone profiles, Playwright WebKit with iPad/iPhone profiles), a **simulated camera**, synthetic touch/pen events and a **mock Claude API**.

**Not tested, because it was not available — please do not assume it works until the checklist is done:**
- **The live Claude API.** No API key could be given to this environment securely (its secure key form refuses Anthropic keys). Real Khmer summary quality, real response times, real token usage and cost, real streaming and real API errors are **unverified**. The app now has ⚙ → *សាកល្បងការភ្ជាប់ AI* and `tools/verify-live.sh` so this takes one minute on the real server.
- **GoDaddy production hosting.** Nothing was deployed. HTTPS, PHP version, outgoing connections, file permissions and streaming behaviour on your plan are unverified (`tools/verify-live.sh` checks them).
- **Physical devices.** No real Samsung tablet/phone, S Pen, iPad, iPhone, camera, on-screen Khmer keyboard, Samsung Internet browser or installed home-screen app. In particular: real storage persistence and eviction behaviour of each browser, the PWA install prompt and splash screens, and iOS background behaviour are unverified. → [DEVICE-CHECKLIST.md](DEVICE-CHECKLIST.md)
- **A real multi-hour meeting.** The endurance test compresses the *amount* of activity of ~4 hours into ~5 minutes; it does not test battery, heat, OS memory pressure or a real idle screen.

## v1.5.0 summary (30 Nov 2026)
v1.4.0 was backed up first (git tag `v1.4.0`, `dist/archive/pdf-meeting-assistant-v1.4.0.zip`, `dist/archive/meeting-assistant-preview-v1.4.html`). All suites below ran on the final code; 0 JavaScript page errors in every run. (The last change — a toolbar fix for the smallest phones in landscape, found by the iPhone SE suite at 12/13 — was followed by a re-run of that suite, 13/13, and of the preview suites.)

| Suite | Engine / profile | Result |
|---|---|---|
| **New** encrypted vault (`tests/e2e-vault.cjs`) | Chromium (Galaxy Tab) / WebKit (iPad Pro 11) | **11/11** / **11/11** |
| **New** 20-step meeting simulation + data-safety cases (`tests/e2e-meeting.cjs`) | Chromium · Galaxy Tab S4, simulated camera, mock AI | **24/24** |
| **New** library on the iPad/iPhone engine (`tests/e2e-library-ipad.cjs`) | WebKit · iPad Pro 11 portrait + landscape, iPhone 15 | **12/12** |
| **New** endurance run (`tests/e2e-longrun.cjs`, 240 cycles) | Chromium · Galaxy Tab S4 | **PASS** |
| **New** preview library checks | WebKit iPhone 15 + Chromium Pixel 7 | **8/8** |
| **New** `tools/verify-live.sh` against the local test server (mock AI) | curl | 40 checks OK; the 3 expected http-only failures |
| Security (10 new checks: password verify/change, self-test) · API smoke | PHP | **38/38** · all pass |
| Unit tests (gestures, index, annotations, scan processing) | Node | **42/42** |
| Regression v1.0/1.1: Android tablet · iPhone 15, SE, 15 Pro Max | Chromium / WebKit | **24/24** · **13/13** each |
| Regression v1.2: search & navigation | Chromium tablet / WebKit iPhone | **15/15** / **15/15** |
| Regression v1.3: Android input, Note Pen, notes, layouts, all document types | Chromium (4 Android profiles) / WebKit | **52/52** / **28/28** |
| Regression v1.4: scanner (simulated camera) | Chromium / WebKit | **25/25** / **2/2** |
| Regression: earlier preview suites on the v1.5 preview | WebKit / Chromium | **14/14 · 8/8 · 22/22 · 10/10** |
| Interface audit: 15 screens × 7 device profiles, automatic overflow / clipping / touch-size check + visual review | Chromium | no findings left |

### The meeting simulation (all 20 requested steps)
Open the installed app with its service worker → sign in → permission for the library → upload the 101-page Khmer PDF (opened and stored in ≈0.5 s, 10.4 MB) → local search "មាត្រា ៧៨០" → jump to page 88 → circle + underline → two answers → handwriting → Khmer notes + AI answer inserted + bookmark → scan a 2-page paper document with the simulated camera → saved as a second document → switch between both through the home screen (no dialogs; each restored exactly: page, answers, strokes, bookmark) → internet off: handwriting and notes still save, the AI question waits, internet on: answer arrives → lock: key removed from the device cache, wrong password refused, right password restores the identical state → close and relaunch: both documents listed, "continue at page 88", 3 answers, 3 strokes, notes intact; "explain more" on a restored answer makes exactly one new request → export notes (Word + TXT).

### Data-loss prevention — what was provoked on purpose
| Situation | Result |
|---|---|
| Storage full while saving (simulated quota error) | Indicator turns red "រក្សាទុកមិនបាន", reason shown in Khmer, work stays on screen, automatic retry; green again only after a real successful save |
| Save interrupted mid-transaction | No partial document, no stray data; document count unchanged |
| App hidden / closed immediately after writing | Pending changes written on "hidden"; all strokes and the last words of the notes present after relaunch |
| No internet at launch | App shell from the service worker; password opens the saved documents; reading/handwriting/notes work; bar says AI needs internet |
| Offline unlock, then internet returns | AI requires a normal online sign-in (no faked session) |
| Browser storage wiped (eviction) | Home screen states that the saved documents are gone and offers "restore from backup" |
| Backup → delete everything → restore | Both documents, answers, strokes, bookmark and notes back; backup file contains no readable text or PDF bytes |
| Tampered stored data | Decryption refuses it (authenticated encryption) |
| Password changed in the app | Saved documents open with the new password, not the old one |
| Password reset on the server | Sign-in asks once for the previous password (dialog in front of the sign-in screen), wrong one refused, then documents open |
| Same file opened twice | Saved copy opens; no duplicate |
| Screen locks in the middle of a scan | Camera off while locked; the scanned page is kept and the review returns after unlocking |

### Endurance (240 cycles ≈ the activity of a 4-hour meeting)
240 page jumps and handwriting strokes, 20 AI questions, 80 note entries, 12 document switches through the library, 4 lock/unlock cycles in 322 s. JS heap 5 → 14 MB (peaks 7–14 MB; no upward trend), canvases 123 → 125, DOM nodes 972 → 1246, storage 17 → 18 MB, saved state ≈ 95 KB per document, slowest save 163 ms. All 240 strokes, all answers and all 80 note entries were present at the end, on screen and in the encrypted store.

### Bugs found and fixed in v1.5
1. A finger starting **outside a page** (grey margin / below the last page) was ignored when finger drawing was on — pinch and scroll did nothing there. Now navigates.
2. The "enter your previous password" dialog (after a password change elsewhere) opened **behind** the sign-in screen and could not be tapped. Now in front.
3. Home-screen "continue at page" was one page too low. Fixed.
4. Landscape tablet toolbar labels overlapped once the Home button and save indicator were added. Fixed (icon-only where needed).
5. Document menu was cut off on 320 px phones. Dialogs now scroll.
6. Long-lock clean-up could discard session notes typed without the library. Notes are no longer discarded by locking.
7. On-screen-keyboard typing did not always count as activity for the auto-lock timer. Now counted (`input`, `touchstart`).
8. Service worker did not precache the Word/HEIC libraries, so those document types could not open offline. Fixed; navigation no longer hangs on weak Wi-Fi (4 s fallback to the cached app).
9. Preview notice did not fit phone landscape. Fixed.
10. Toolbar overflowed on the smallest phones in landscape (568 px) with the new Home button and save indicator. Fixed.
One test of v1.3 was rewritten because its feature changed on purpose (notes are saved encrypted instead of as plain text).

### Known limitations of v1.5
1. **One library per device and browser**; no sync between tablet and phone (by design — nothing is uploaded). Use backup/restore to move.
2. **Forgotten password = saved documents on the device are unrecoverable.** The server only stores a password hash and never has the documents or their key.
3. **Browser storage is not a vault with guarantees.** The app requests persistent storage, but the browser decides (the emulated browsers answered "not granted"; installed PWAs usually get it). iOS may clear storage of sites that are not installed to the home screen after weeks without use. Regular backups are the protection.
4. **Encryption protects stored data, not an unlocked device.** While the app is unlocked (and for the auto-lock time after closing it without locking), someone holding the tablet can read the documents. Lock or sign out before handing the device over.
5. **Large documents use memory twice while saving** (the file and its encrypted copy, briefly). 100–150 MB files on phones with little memory may fail to save — the app then says so; the document itself still opens.
6. Search-result lists and password-protected-PDF passwords are not stored (searches re-run locally; the PDF password is asked again).
7. In-app password change needs internet. Offline unlock needs one earlier online sign-in on that device.
8. Meeting notes are one notebook for all documents (so they continue across documents during a meeting), not one per document.
9. The idle lock (default 10 min) asks for the password during quiet listening; see INSTALL "For the meeting day".
10. Preview: any text "signs in" (no server), so the library password is whatever was chosen when saving was switched on; AI is simulated; the live camera is blocked by the viewer.
11. All v1.3 / v1.4 limitations remain (old .doc as text only, Word layout approximate, no on-device Khmer OCR, edge detection needs contrast, iPhone has no flashlight / still-photo API).

---

# Testing report — v1.4.0 (built-in document scanner)

## Read this first: simulated camera vs. physical devices
**No real camera was used.** All scanner tests ran in a cloud container with emulated browsers:
- **Simulated camera (Chromium):** Chromium's fake capture device played a *synthetic* video of a photo of a tilted Khmer page on a dark table (`tests/fixtures/scan/camera-tilted.y4m`, 720×960). Permission prompts, the flashlight, several rear lenses (Samsung "camera2 0 / camera2 2"), a refused permission and the app going to the background were **simulated by stubbing the browser's media APIs**.
- **Test photos:** generated with ImageMagick from a Khmer test page with a red stamp and a blue signature — angled with a corner shadow on a dark table, on a light grey desk (low contrast), and sideways — with the exact page corners recorded, so detection accuracy is measured, not eyeballed.
- **WebKit (iPhone engine):** Playwright's WebKit has no camera; only the photo / native-camera fallback and the image processing were tested there.
- **Not tested on hardware:** real Samsung / Android / iPhone cameras, autofocus, real lens selection, real flashlight, image quality of real photos under room lighting, physical orientation changes, the installed PWA, and the real GoDaddy HTTPS site. See the checklist at the end.

## v1.4.0 summary (29 Nov 2026)
All suites ran on the final code with 0 JavaScript page errors. Note on one re-run: the first full v1.3 Chromium run had 3 meeting-notes steps fail because the AI answer just before them was refused by the local server's 12-requests-per-minute limit (a security feature; the Android section sends many requests in a row). The test now waits one minute before that section and checks the answer is not an error card; the re-run passed 52/52.
v1.3.0 was backed up first (git tag `v1.3.0`, `dist/archive/pdf-meeting-assistant-v1.3.0.zip`, `dist/archive/meeting-assistant-preview-v1.3.html`).

| Suite | Engine / profile | Result |
|---|---|---|
| **New** scanner end-to-end (`tests/e2e-scan.cjs`), simulated camera | Chromium · Pixel 7, Galaxy S9+, Galaxy Tab S4 with Samsung Internet UA | **24/24** (incl. plain-http fallback check) |
| **New** scanner fallback + processing | WebKit · iPhone 15 | **2/2** |
| **New** scanner in the single-file preview (camera blocked as in claude.ai) | WebKit iPhone 15 + Chromium Pixel 7 | **10/10** |
| Unit tests (incl. **13 new** scan-processing tests: corner accuracy, warp, shadows, stamp colour, B&W, skew, PDF) | Node | **42/42** |
| Regression: v1.3 suite (Android input, Note Pen, notes, layouts, all document types) | Chromium (4 Android profiles) / WebKit | **52/52** / **28/28** |
| Regression: Android tablet (S Pen, palm rejection, gestures, lock, offline…) | Chromium · Galaxy Tab S4 | **24/24** |
| Regression: iPhone | WebKit · iPhone 15, SE, 15 Pro Max | **13/13** on each |
| Regression: search & navigation | Chromium tablet / WebKit iPhone | **15/15** · **15/15** |
| Regression: earlier preview tests on the v1.4 preview | WebKit / Chromium | **14/14 · 8/8 · 22/22** |
| Security (new: camera Permissions-Policy check) · API smoke | PHP | **29/29** · all pass |

### What the scanner tests verify
- **Opening:** the separate ស្កេនឯកសារ button opens the live camera at once; the request is rear camera (`facingMode: environment`), video only (no microphone).
- **Detection accuracy** (vs. the known corners): tilted page with shadow **0.71 %**, light desk **0.42 %**, sideways **0.38 %** of the image size (unit tests, full-size photos); through the simulated camera **0.71 %**. Live outline appears while aiming. Detection takes ≈ 50–100 ms per photo (Node).
- **Enhancement:** in the shadowed photo the spread of paper brightness in the margin drops from **46 to 5** levels and the paper becomes white (≥ 225); the **red stamp keeps its colour** (4,468 red pixels vs. 3,937 in the flattened original); B&W output is pure black/white with the shadowed corner *not* turned black; text tilt of a flat page estimated at **3° for a true 3°**.
- **Controls:** four modes each re-render; original photo viewable; corner drag (with magnifier) changes the crop and "Automatic" restores it; rotate 90°; retake; keep & next; review: reorder, retake one page in place, add, delete with confirmation; PDF export read back by pypdf (correct page count).
- **Reader integration:** the scan opens immediately as a 2-page document; a one-finger circle sends exactly one AI request containing only images of the circled area; Note Pen, add-to-notes and zoom work; Scan again with a scanned document open shows its pages, adds a page and reopens (asks first, because marks would be cleared).
- **Privacy:** **0 AI requests and 0 external requests** during the whole scanning session; scanned pages are released on "New document" (app and scanner memory).
- **Camera shutdown:** 0 live camera tracks after the review, after closing, while the app is in the background (and the camera restarts on return), and after the lock screen appears.
- **Samsung lens selection (simulated):** when the default stream is the ultra-wide "camera2 2", the app reopens "camera2 0"; the front camera is excluded; a lens-switch button appears. **Flashlight (simulated torch):** button shown and toggles on → off; hidden on a camera without torch.
- **HTTPS:** opened over plain http (not a secure context) the live camera is not offered and the Khmer message explains that HTTPS is needed, with the native-camera button.
- **Fallbacks:** permission refused → Khmer instructions + **native camera** input (`capture="environment"`, `accept="image/*"`) → photo auto-cropped (0.42 %) and opened; several photos picked at once are each auto-cropped; a photo without visible page edges keeps the whole photo and straightens the text.

### Bugs found and fixed during v1.4 testing
1. **The app's own security header blocked the camera** (`Permissions-Policy: camera=()` in PHP and `.htaccess`): on the real site the live scanner could never have started. Now `camera=(self)`.
2. Delete-page confirmation opened **behind** the scanner screen (could not be tapped) — stacking order fixed.
3. Corner editor outline was shrunk to a 26 px box by a generic icon style — fixed.
4. Tablet landscape: the scanned-page preview ran below the screen — fixed (the test now checks it fits).
5. Samsung lens switching stopped the first camera before the replacement was confirmed — now falls back to the default camera if the switch fails.
6. **Portrait tablets** (Galaxy Tab S4 712 px, iPad mini 768 px): toolbar overflowed (already slightly in v1.3) — compact layout.
7. Scanned pages stayed referenced in the scanner after "New document" — now wiped.

### Honest limitations of v1.4
1. **Physical cameras are untested.** Real Samsung devices differ in lens order, autofocus, exposure and `takePhoto()` support; the main-camera choice relies on lens labels ("camera2 0"), which some phones do not provide (then the browser's default rear camera is used and the lens-switch button can be used).
2. **Live in-app camera resolution** depends on the browser: Android Chrome (and other Chromium browsers such as Samsung Internet, where supported) can take a full-resolution still photo; **iPhone Safari gives only the video frame (typically 1920×1080 or 4K, depending on the model)**, which is readable for normal text but weaker for very small print. For maximum detail use **បើកកាមេរ៉ាទូរស័ព្ទ** (native camera) — it uses the phone's full camera.
3. **The flashlight** works only where the browser exposes it (many Android phones in Chrome; **not on iPhone**, where the button stays hidden).
4. **Edge detection is classical image processing**, not machine learning: it needs the page to contrast with the background or have visible edges. White paper on a white table, pages held in hand, folded or curled pages, or several papers overlapping may need manual corners. Curved pages (thick books) are not flattened.
5. **Orientation:** a page photographed sideways is cropped correctly but must be turned with **បង្វិល** (no automatic text-direction detection).
6. **Khmer OCR is not done on the device.** Scanned pages are images; circling sends the image region to Claude; making the whole page searchable uses the existing consent-based "AI reading" (cost shown first).
7. **Processing speed on phones** was not measured on hardware; in the test environment a page takes ≈ 0.2 s (warp + enhancement). Older phones may take 1–3 s per page; a spinner is shown.
8. **Preview:** the claude.ai viewer blocks the live camera, so the preview uses the native-camera / photo fallback (labelled). The live camera, flashlight, lens switching, PWA mode and HTTPS behaviour can only be tested on the hosted site.

### Checklist for the real devices (please do on the hosted site before relying on it)
On your father's **Samsung phone** (Samsung Internet **and** Chrome), the **Samsung tablet**, and your **iPhone** (Safari and the home-screen app):
1. Tap **ស្កេនឯកសារ** → the permission prompt → **Allow** → the rear camera shows inside the app (not the gallery).
2. Hold over a printed page: the blue outline follows the page. Tap the shutter: page cropped and straight. Try a page in shadow and one on a light table.
3. Check small Khmer text, a stamp and a signature in **ពណ៌ច្បាស់**; compare **ស-ខ្មៅ**; tap **រូបដើម**.
4. Drag a corner (magnifier visible). Rotate. Retake.
5. Scan 3 pages, reorder, delete one, add one, **រក្សាទុកជា PDF**, **បើកអាន**.
6. Circle a paragraph with a finger and with the S Pen → AI explanation.
7. Flashlight button (Android) on/off. On Samsung, is the picture sharp up close? If not, try the lens-switch button.
8. Lock the phone / switch apps while the camera is open → the camera light goes off; coming back resumes.
9. Refuse the permission once → the Khmer help and **បើកកាមេរ៉ាទូរស័ព្ទ** work.

---

# Testing report — v1.3.0 (Android finger drawing, all document types, notes, Note Pen)

## Read this first: emulated vs. physical testing
**Every test below ran in emulated browsers in a cloud container** — Playwright Chromium with Android device profiles (Galaxy Tab S4, Pixel 7, Galaxy S9+ with a Samsung Internet user-agent) and Playwright WebKit with iPhone/iPad profiles. Touch, finger and S Pen input were *synthesised* as Pointer Events (`pointerType` touch / pen, contact size, pressure). **No physical Android phone, Samsung tablet, S Pen or iPhone was used, and Samsung Internet itself was not run** (only its user-agent and a "fine pointer" report were emulated). Real hardware can differ in palm contact sizes, S Pen hover events, browser gesture handling and fonts, so the checklist at the end must be done on the real devices before deployment. No real Claude API calls were made (a local mock API was used); the application was **not deployed to GoDaddy**.

## v1.3.0 summary (29 Nov 2026)
All suites were re-run on the final code; 0 JavaScript page errors in every run.
v1.2.0 was backed up first: git tag `v1.2.0`, `dist/archive/pdf-meeting-assistant-v1.2.0.zip`, `dist/archive/meeting-assistant-preview-v1.2.html` (its preview link is unchanged).

| Suite | Engine / device profile | Result |
|---|---|---|
| **New** v1.3 end-to-end (`tests/e2e-v13.cjs`): Android input on 4 profiles, Note Pen, notes, layouts, 6 document formats, photos, HEIC | Chromium · Pixel 7, Galaxy S9+ (Samsung Internet UA), Galaxy S-Pen phone (fine pointer, 52 px finger), Galaxy Tab S4 | **52/52** |
| **New** v1.3 end-to-end, Safari engine (notes, Note Pen, layouts, all documents, HEIC) | WebKit · iPad Pro 11, iPhone 15 | **28/28** |
| **New** v1.3 preview checks (single file, no server, no network) | WebKit iPhone 15 + Chromium Pixel 7 | **22/22** |
| Unit tests (gestures, document index, **new** annotations) | Node | **29/29** |
| Regression: Android tablet (S Pen, palm rejection, gestures, lock, offline, long PDF…) | Chromium · Galaxy Tab S4 | **24/24** |
| Regression: iPhone (finger drawing, Scroll mode, Settings, scanned/long PDF) | WebKit · iPhone 15, iPhone SE, iPhone 15 Pro Max | **13/13** on each of the 3 |
| Regression: v1.2 search & navigation | Chromium tablet / WebKit iPhone 15 | **15/15** + **15/15** |
| Regression: v1.1/v1.2 preview tests (on the v1.3 preview file) | WebKit iPhone 15 | **14/14 + 8/8** |
| Security / API smoke | PHP | **28/28** security (new: strict script CSP check) · API smoke all pass |

### 1. Android finger drawing (highest priority) — what was verified
Reproduced first: with v1.2 logic, one finger only scrolled on (a) Samsung phones reporting a fine pointer, (b) any phone after the S Pen touched the screen once, (c) tablets. After the fix, on **all four Android profiles**:
- **AI Pen, Automatic:** a one-finger circle creates exactly one selection and one AI request, with **0 px scrolling**; one-finger underline and vertical line also work.
- **Two fingers** scroll the document (≈300 px) and pinch-zoom it (×2.6), with no drawing and no AI request.
- **S Pen** circle draws while a palm (80 px contact) touches the screen during the stroke, and another touch in the same instant after the pen lifts — both palms ignored, no scroll. **After 0.6 s, one finger draws again** (stylus detected ≠ finger drawing disabled).
- **Settings → Stylus only:** finger scrolls, pen draws. **Finger drawing:** finger draws even immediately after pen use.
- **Scroll mode:** one finger scrolls; no drawing, no AI.
- Found during regression and fixed: once fingers draw on tablets, the touch handler also swallowed taps on buttons *inside* the document area (empty-screen “បញ្ចូលឯកសារ”, Back). Controls are now excluded.

### 2. Documents
| File (Khmer test document made with LibreOffice) | Pages | Outline rows | Local search | Circle → sent to Claude |
|---|---|---|---|---|
| .docx | 4 | 33 | ✓ | selected text only, 0 images |
| .odt | 3 | 28 | ✓ | text only |
| .rtf | 2 | 28 | ✓ | text only |
| .txt | 2 | 28 | ✓ | text only |
| .doc (Word 97–2003) | 2 | 31 | ✓ | text only (no formatting) |
| PDF exported by LibreOffice | 2 | – | ✗ | **text layer garbled** → detected, page image sent (as designed) |
| JPEG, PNG, WebP, HEIC, EXIF-rotated JPEG | 1 each | – | after AI reading | cropped region image |
| 3 photos → arranged (moved, rotated, one removed) | 2 | – | – | – |
- Word formatting check: table, bold runs, list items present; Khmer font names mapped to available Khmer fonts.
- HEIC decodes in ≈0.4–0.8 s (emulated) inside the isolated worker; EXIF orientation applied (portrait result).
- Unsupported file → Khmer error message; Google Docs button → private download instructions (Drive picker hidden because not configured).
- Real ministry Word files, real phone photos of documents and an actual Google Docs export were **not** available; please try them in the preview.

### 3. Notes, Note Pen, layouts
- Note Pen: finger and pen strokes saved as annotations; **0 AI requests**; colour, thickness, highlighter, undo, redo, eraser (removes only touched strokes); stroke pixel found at the same page position after 200 % zoom, scrolling and rotating the device to portrait.
- Meeting notes: Khmer typing, bold, bullets, numbering, undo/redo; **0 AI requests while typing**; restored after reload (session storage) and **nothing in permanent storage** until the permission dialog is accepted; cancel = not saved; “remove from device” works; clear asks for confirmation; session notes wiped on sign-out.
- “Add to notes” on an answer inserts the passage, answer and page reference. Export: TXT (UTF-8 with BOM) and Word .docx verified by unzipping (Khmer text, bold, Word numbering, *Khmer OS Siemreap*). File names are ASCII (`meeting-notes-YYYY-MM-DD`) because a Khmer file name was replaced by "download" in Chromium.
- Layouts: tablet split (793/341 px), full-screen notes (1138 px), full-screen document (1082 px); phone tabs in the bottom panel. Found and fixed: on 320 px phones (iPhone SE 1st gen, Galaxy S9+ profile) the toolbar overflowed with the new Note Pen button — the page counter is now hidden below 350 px.

### 4. Honest limitations of v1.3
1. **Physical-device behaviour is unverified** (see above). In particular: real palm sizes and S Pen hover on Samsung devices, Samsung Internet's own gesture handling, and Khmer typing with Gboard / Samsung Keyboard / iOS keyboard in the notes editor.
2. **.doc (old Word) opens as plain text** — no tables, images or formatting. Encrypted/password-protected Word files are refused. Save as .docx or PDF for full fidelity.
3. **Word layout is approximate**: docx-preview renders in the browser, so page breaks, exact spacing, text boxes, footnotes, equations, SmartArt and some table borders can differ from Microsoft Word. Fonts not installed on the device (e.g. *Khmer OS Muol Light*) fall back to the bundled Khmer font.
4. **PDFs with broken Khmer text layers** (common from LibreOffice and some Chrome exports, and legacy Limon fonts) are not locally searchable; the app falls back to images for answers, and AI reading (with consent and cost) makes them searchable.
5. **Khmer OCR is not done locally.** Photos and scans are read by Claude only when the user asks (selection, or “AI reading” with consent). A local Khmer OCR engine (e.g. Tesseract khm) was not added: its accuracy on Khmer legal text is low and it would add several megabytes to every device.
6. **Google Drive picker** needs your own Google Cloud OAuth client and was **not tested** (no credentials). Downloading from Google Docs as .docx / PDF is the tested path.
7. **Spreadsheets, PowerPoint, Pages/Keynote, .zip and password-protected PDFs/Word files are not supported.**
8. **Preview:** AI answers are simulated; notes export in the claude.ai preview uses the viewer's download prompt (works only where the claude.ai app allows saving files).
9. Content-Security-Policy now permits inline styles (needed for Word formatting); scripts are still limited to the app's own files.

### 5. Checklist for the real devices (please do before deployment)
On your father's **Android phone** and **Samsung tablet** (Samsung Internet *and* Chrome), and on your **iPhone** (Safari), using the preview link:
1. AI Pen: one-finger circle, underline, vertical line → simulated answer appears; the page does not move while drawing.
2. Two fingers: scroll and zoom smoothly.
3. Tablet: S Pen circle with the hand resting on the screen → only the pen counts. Then lift the pen, wait a second, draw with a finger → it works.
4. Settings → Stylus only / Finger drawing / Automatic behave as described.
5. Note Pen: write, highlight, erase, undo; zoom and rotate — the ink stays in place.
6. Open a real Word file, a Google Doc downloaded as .docx, and 2–3 phone photos of Khmer pages (arrange dialog).
7. Notes: type in Khmer with the normal keyboard, bullets, bold; add an answer to notes; export Word and open it in Word / WPS.
8. iPhone: an iPhone photo (HEIC) opens.

---

# Testing report — v1.2.0 (adds search & navigation)

## v1.2.0 summary (28 Nov 2026)

v1.1.0 was backed up first (git tag `v1.1.0`, `dist/archive/pdf-meeting-assistant-v1.1.0.zip`, `dist/archive/meeting-assistant-preview-v1.1.0.html`).

| Suite | Result |
|---|---|
| Unit tests (gestures + new document index, using the real PDF.js on the Khmer test PDFs) | **25/25** |
| **New** search & navigation end-to-end, Android tablet (Chromium, Galaxy Tab S4) | **15/15** |
| **New** search & navigation end-to-end, iPhone 15 (WebKit / Safari engine) | **15/15** |
| Regression: Android tablet end-to-end (S Pen, palm rejection, gestures, lock, offline…) | **24/24** |
| Regression: iPhone end-to-end (iPhone 15, iPhone SE 3rd gen) | **13/13** each |
| Security (now incl. the 4 new AI endpoints: sign-in, CSRF, validation, budget) | **27/27** |
| API smoke test | all pass |
| v1.2 preview, opened as a local file on iPhone WebKit: original checks + new search checks | **14/14 + 8/8** |

### What the new tests verify
- **Indexing** starts automatically and does not block reading: the 101-page Khmer document was scrollable while indexing ran; indexing finished in **≈3.7 s** (tablet Chromium, including page rendering) and **≈1.4 s** (iPhone WebKit); **0.37 s** for the index itself in Node. Progress bar shown during indexing.
- **Outline**: on the 2-page draft, all 5 chapters (with their titles) and all 10 articles, with correct pages; the national motto is excluded. On the 101-page document, **894 of 900** articles: every article heading present in the extracted text is in the outline (the 6 others sit exactly on the generated fixture's page breaks and are missing from the extracted text itself).
- **Accuracy against an independent reader**: page numbers are compared with **pypdf**, not with the app's own index: "មាត្រា ៧៨០" → page 88 in both; chapter 20 → page 5 in both; tapping jumps there, the highlight is on screen, Back returns to the previous position.
- **Search quality**: Khmer exact phrases regardless of spacing; Khmer/Arabic digits ("ថ្ងៃទី 31" finds "ថ្ងៃទី៣១"); article numbers do not match longer numbers (៧៨ ≠ ៧៨០); a natural-language Khmer question finds the 72-hour reporting rule locally, without any API call; with AI-expanded terms, "ពិន័យ" (fine) finds the article that says "ទណ្ឌកម្មវិន័យ".
- **Privacy & cost guarantees** (checked on the requests actually sent): local search sends nothing; AI search asks for consent once per document; the expansion step sends only the query (< 600 characters); ranking sends ≤ 12 passages (≈ 3.8 k characters); an invented citation `[999]` from the model is removed; the overview sends a 21.7 k-character outline instead of the 10.7 MB PDF, after a consent dialog with a cost estimate; reopening a search from history makes no new API call; offline, AI search refuses politely while local search works.
- **Scanned PDF**: pages reported as not searchable; AI reading asks for consent with a per-page cost; afterwards the page is searchable and results are labelled "អានដោយ AI". **Garbled-text PDF**: pages flagged as unreadable, never falsely searchable.
- **AI Pen on a search result** produces the normal answer card; it appears in the history.
- **Clearing**: a new document clears the index, results, history, highlight and Back stack.
- **Real tap** on the empty-screen upload button opens the file picker. This found and fixed a bug: taps on buttons inside the document area were captured by the pen/scroll handler.

### Honest limitations of v1.2
1. **No real Claude calls were made** (still no API key in this environment). AI search, the overview and AI reading of scanned pages were verified only against the test mock: request contents, limits, consent and the citation filter. The quality of Claude's Khmer synonym expansion, ranking, overviews and scanned-page transcription, and the real costs, still need the live test on your server.
2. **Local search is text matching, not true semantic understanding.** Natural-language questions work through word overlap; finding passages that use *different* terminology needs AI search.
3. **Scanned or garbled pages are not searchable locally** until AI reading is used, which costs about US$0.06 per page with Opus 5.5 (estimate). Highlights on AI-read pages are approximate bands, because Claude estimates paragraph positions.
4. **Outline detection** relies on Khmer heading words (ជំពូក, ផ្នែក, មាត្រា…) and layout. Documents numbered only "១. ២. ៣." without heading words, or with headings inside tables, may give a sparse outline. Centred subtitle lines can appear as headings.
5. **Match highlights** are positioned proportionally within a line and padded by about one character. On Khmer text they can be off by a few characters; the line and passage are always correct.
6. Test documents are generated drafts, **not real ministry PDFs**. Please try your father's real documents in the preview.
7. In the **preview**, AI search uses a small built-in synonym list (clearly labelled simulated), and AI reading of scanned pages is unavailable.

---

# Testing report — v1.1.0 (adds iPhone / iOS Safari support)

Test date: 28 Nov 2026. Environment: Linux build container, PHP 8.3.6, Chromium (Playwright) emulating a **Samsung Galaxy Tab S4** (landscape 1280×800 at 2× and portrait), Node 22.

This report separates what **was actually tested** from what **still needs your tablet, your API key or your GoDaddy hosting**. No numbers below are estimates unless they are marked as such.

## Summary

| Area | Status |
|---|---|
| PDF reader, tablet layout, gestures, selection mapping | ✅ Tested (automated, emulated tablet) |
| **iPhone / iOS Safari**: portrait, landscape, upload, finger gestures, PWA metadata | ✅ Tested on **WebKit (Safari engine)** with iPhone 15, iPhone SE (3rd gen) and iPhone 14 Pro Max profiles (§5) |
| Real iPhone hardware + Add to Home Screen install | ⏳ Needs your iPhone and a deployed HTTPS subdomain (IPHONE-TEST-GUIDE.md) |
| Backend security, limits, error handling, streaming relay | ✅ Tested (automated, against a **test-only mock** of the Claude API) |
| Real Claude API: Khmer answer quality, real latency, real cost | ⏳ **Not yet run**: no API key was available in the build environment. Run `php app/bin/benchmark.php` after installation (INSTALL.md §6) |
| Real Android tablet + S Pen (pressure, palm rejection on hardware, PWA install prompt) | ⏳ **Needs your device** (checklist below) |
| GoDaddy hosting (PHP version, streaming behaviour, timeouts) | ⏳ **Needs your hosting**: `php app/bin/check-env.php --api` |

## 1. Unit tests: gesture recognition (`node --test tests/unit/*.test.mjs`): 14/14 pass

| Test | Result |
|---|---|
| Text model groups Khmer runs into lines and paragraphs (heading + 2 paragraphs) | PASS |
| Imperfect circle (20% gap, wobble, noise) → circle | PASS |
| Overshooting double loop → circle | PASS |
| Slanted, wobbly and bowed underline → underline | PASS |
| Vertical line and "[" bracket → vertical | PASS |
| Tap / dot → ignored, no request | PASS |
| Oval drawn as two separate arcs → one circle | PASS |
| Two parallel underlines stay underlines (multi-line underline) | PASS |
| Circle around line 2 selects exactly line 2 | PASS |
| Underline below line 4 selects line 4, not line 5 | PASS |
| Partial underline selects only the underlined run | PASS |
| Vertical line beside a paragraph selects the whole paragraph | PASS |
| Scanned page (no text) → region of interest computed | PASS |
| Khmer cluster integrity when slicing (no orphan vowels/coeng) | PASS |

## 2. End-to-end Android tablet tests (`node tests/e2e.cjs`): 24/24 pass, 0 page errors (re-run after the iPhone changes: S Pen, palm rejection and finger scrolling unchanged)

Stylus input is simulated with real `PointerEvent`s of type `pen`, fingers with type `touch`. Requests reach the real PHP backend, which streams from a **mock** Claude endpoint (test only).

| Test | Result | Detail |
|---|---|---|
| Sign-in screen; wrong password rejected; disclosure shown | PASS | |
| Open Khmer PDF with correct text layer | PASS | opened in 232 ms |
| **Circle** around Article 5 → correct paragraph, heading "មាត្រា ៥" detected, 1 image, Khmer answer streamed into both sections | PASS | Article 6 not included |
| Circling the same passage again → no new API call | PASS | duplicate guard |
| **Underline** one line of Article 6 → only that line | PASS | the next line is not included |
| **Vertical line** beside Article 4 → whole paragraph | PASS | |
| **ពន្យល់បន្ថែម** → detail mode (effort `medium`, 8k tokens), appended to the same card | PASS | |
| Zoom ~200% + horizontal/vertical scroll, then circle 2 lines → exactly those 2 lines | PASS | coordinates independent of zoom |
| Finger drag scrolls, never triggers AI | PASS | |
| Palm-sized touch right after pen use is ignored | PASS | |
| Two-finger pinch zooms the document (not the UI) | PASS | ×2.00 |
| Undo removes the last selection and its answer | PASS | |
| Scroll mode: the pen scrolls instead of drawing | PASS | |
| PDF with **broken Khmer extraction** → detected ("garbled"), garbled text not sent, region + page images sent | PASS | see finding A |
| **Scanned** image-only Khmer PDF, underline → region image (33 KB) + page image (207 KB) | PASS | |
| **Offline**: banner shown, request queued, sent automatically on reconnect | PASS | |
| **Long document** (121 pages): opens in 201 ms, only 3 page canvases alive at page 100, JS heap 10 MB, selection on page 100 reports "Page: 100 of 121" | PASS | lazy rendering + memory caps |
| Lock now: document hidden; unlock keeps the document | PASS | |
| Automatic lock after inactivity | PASS | |
| Dark mode | PASS | |
| Service worker caches only static files: no `/api/`, no PDFs | PASS | 22 static entries |
| Sign out clears the document and ends the server session | PASS | |
| **Portrait** layout: answer in the bottom panel, selection stays visible above it | PASS | |
| Android **phone** (Pixel 7): finger drawing auto-on, switches off after a stylus is used; the tablet stays pen-only | PASS | v1.1 |

Screenshots: `docs/screenshots/01…09` (sign-in, privacy notice, landscape answer, zoomed, scanned, offline, settings, dark, portrait).

### Measured timings (emulated tablet, local server, mock API)
| Step | Measured |
|---|---|
| Open 2-page PDF | 232 ms |
| Open 121-page PDF | 201 ms |
| Pen lift → highlight + answer card visible (includes the deliberate 650 ms multi-stroke wait) | 667 ms |
| First answer text at the client (mock API, so this measures app overhead only) | 195 ms |

These numbers exclude Claude's own response time. Real time-to-first-text is expected to be dominated by the Claude API. Measure it with `php app/bin/benchmark.php` (it prints first-text and completion times per case).

## 3. API tests (`tests/api-smoke.sh`): all pass
Unauthenticated → 401 · wrong password rejected · foreign `Origin` → 403 · login → new CSRF token · streaming SSE (meta → 16 deltas → done) · identical request within 15 s → `duplicate` · missing CSRF → 403 · non-image upload → `bad_image_type` · logout ends the session.

The request sent to Anthropic was inspected: `model: claude-opus-5-5`, `thinking: adaptive`, `output_config.effort: low`, `max_tokens: 4000`, `fallbacks: "default"` + `anthropic-beta: server-side-fallback-2026-07-01`, system prompt with `cache_control`, image as `media_type: image/jpeg`.

## 4. Security tests (`tests/security.sh`): 18/18 pass
Setup rejects a wrong setup key · enforces password length · creates the password · **disables itself after first use** · password stored only as an argon2id/bcrypt hash · login **locked after N failures** (even the correct password is refused during lockout) · `/app/…`, `/storage/…`, `/_boot.php` blocked · CSP header on the app page · API responses `no-store` · session cookie HttpOnly · **daily budget guard** stops requests · **per-minute rate limit** · API 401 → "api_auth", 529 → "api_overloaded", refusal → "refusal" · **logs contain no document text**.

Reviewed in code (not automated): secure cookie (`__Host-` prefix, `Secure`, `SameSite=Strict`) when served over HTTPS; HSTS over HTTPS; session regeneration on login; idle (30 min) and absolute (12 h) server session expiry; password change invalidates all sessions; HTML from the model is escaped before Markdown rendering; document text is wrapped in tags the model is told to treat as data.

## 5. iPhone tests on WebKit (`tests/e2e-iphone.cjs`): 13/13 pass on each device, 0 page errors

Engine: Playwright WebKit build 2359 (Safari engine, Safari 26 user agent), device profiles **iPhone 15**, **iPhone SE (3rd gen)** (smallest current screen, 375 px) and **iPhone 14 Pro Max**, each in portrait and landscape. Fingers are simulated with `touch` PointerEvents. This is Safari's rendering and JavaScript engine running on Linux, **not a physical iPhone**, so touch hardware, iOS memory pressure and the real Add to Home Screen flow still need your phone.

| Test | Result |
|---|---|
| Portrait sign-in fits; password field ≥16 px (prevents iOS auto-zoom) | PASS |
| PWA: Apple meta tags, 180 px home-screen icon, 10 iPhone splash screens, manifest, service worker ready, "Add to Home Screen" hint shown in Safari | PASS |
| Upload PDF through the file picker and render; toolbar fits without overflow (also at 375 px); finger drawing auto-enabled | PASS |
| **Finger circle** in AI Pen mode → only Article 5 sent; Khmer answer streamed (both sections) | PASS |
| **Finger underline** → only the underlined line | PASS |
| **Finger vertical line** → whole paragraph | PASS |
| Two-finger drag scrolls in AI Pen mode, no AI request | PASS |
| Two-finger pinch zooms the document (the UI does not zoom) | PASS |
| **Scroll mode**: one finger scrolls normally, no AI request | PASS |
| Settings → finger drawing Off → fingers navigate again | PASS |
| Scanned PDF → image fallback (region + page image rendered by WebKit canvas) | PASS |
| 121-page PDF: opens in 0.46–0.63 s; only 3 canvases alive (2.0–4.2 MP in total) under the tighter iOS memory limits | PASS |
| **Landscape**: document left, answer panel right (253–309 px), finger circle → answer | PASS |

Screenshots: `docs/screenshots/iphone-01…06`. Fixed during these tests: the toolbar overflowed on 375–393 px wide iPhones (now compact), and the answer panel was too narrow in phone landscape (phones now default to a 38% panel).

## 6. Findings during testing (fixed or handled)
- **A. Khmer text extraction is often unreliable.** A Chromium-generated Khmer PDF extracts with `\x00` in place of subscript consonants and with reordered vowels (e.g. "េសចក" for "សេចក"). The quality detector flags this ("garbled"), and the app then sends images instead of trusting the text. This confirms that image-based reading is necessary for real ministry PDFs.
- **B. Short pen strokes cut words.** An underline that started a little late selected "ត្រា ៦" instead of "មាត្រា ៦". Fixed: partial selections now snap to the nearest space (Khmer phrase boundary), and underlines covering at least 70% of a line select the whole line.
- **C. Re-circling the same passage slightly differently** created a second request. Fixed with a fuzzy (character-bigram) duplicate check.

## 7. Still to test with your device, key and hosting

**With the API key (≈5 minutes, about US$0.10–0.20):** `php app/bin/benchmark.php --out=storage/benchmark.md`
- [ ] Khmer quality of សេចក្តីសង្ខេប / អត្ថន័យ (natural, correct terminology, no invented provisions)
- [ ] Scanned-image case: Claude reads the Khmer from the image correctly
- [ ] Prompt-injection case: the answer stays in Khmer and ignores the embedded instruction
- [ ] Real time to first text and total time; real cost per answer (printed per case)
- [ ] Optional: switch `model` to `claude-sonnet-5-5` and compare quality and cost

**On the Android tablet with S Pen:**
- [ ] Install to home screen (icon, splash screen, standalone window)
- [ ] Pen draws in ប៊ិច AI mode; fingers scroll and pinch; the palm resting on the screen doesn't scroll or draw
- [ ] Circle, underline and vertical line on a real ministry PDF (text-based and scanned)
- [ ] Landscape ↔ portrait rotation while a document is open
- [ ] Wi-Fi off → offline banner → Wi-Fi on → answer arrives
- [ ] Open a long document (100+ pages): scrolling smoothness, no browser reload from memory pressure
- [ ] Answers stream word by word (if they appear all at once, see INSTALL.md §9; GoDaddy buffering)

**On your iPhone:** the checklist in [IPHONE-TEST-GUIDE.md](IPHONE-TEST-GUIDE.md) §4.

**On GoDaddy:** `php app/bin/check-env.php --api` (PHP version, extensions, storage, live API call).

When you have run these, send me the benchmark output and any problems, and I'll update this report and tune the prompts if needed.
