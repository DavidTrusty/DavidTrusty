# ChandyDocument — decisions waiting for the owner (v3.2)

Everything that could be built and tested without your approval is done (see `docs/V3.0-FEATURE-COMPLETION.md`).
What remains needs a **decision from you**, because it changes production, spends money, sends data to another
company, or involves consent or key custody. Nothing below has been done.

How to read the columns:

- **Cost**: extra money beyond what you already pay (hosting + the Anthropic account). "AI use" means normal per-request
  billing on the existing Anthropic account.
- **Credentials**: what someone would have to create or enter. They are never put in chat, email, or the code
  repository; they go into the server's `app/config.php` or the app's own settings.
- **Existing services?**: can it be done with what you already have (GoDaddy cPanel hosting, the Claude API key,
  the devices)?
- **Need**: *Essential* = needed to use the new version safely; *Recommended* = strongly advised; *Optional* = only if
  you want the feature.

## A. Steps on the way to production (in this order)

| # | Feature | What it does | Why your approval is needed | Cost | Credentials | Existing services? | Need |
|---|---|---|---|---|---|---|---|
| 1 | **Staging copy** (`staging.chandyhack.com`) — **approved 4 Dec 2026; waiting for the cPanel steps** (`docs/STAGING-PLAN.md` §2–3a) | a separate test copy on the same hosting, with its own empty storage, to try everything on real devices with the real Claude API | creates a subdomain on your hosting account; uses the API key | US$0 hosting; AI use capped at US$1/day on staging | cPanel login; the existing Claude API key copied into staging's config; a new staging password | Yes | **Essential** before production |
| 2 | **Real-device testing** | the checklist in `docs/STAGING-PLAN.md` §4 (stylus, OCR speed, microphone, camera, offline on iPad, Word opening the export) | only you have the devices; results decide production | US$0 | none | Yes | **Essential** |
| 3 | **Real AI quality and cost check** | the same synthetic letters run through the main model and the cheaper model; quality and cost compared | spends a little money; uses the API key | a few US$ of AI use (capped by staging's budget) | the existing API key, on staging only | Yes | Recommended |
| 4 | **Production deployment of v3.1** | replaces the program files of chandyhack.com (now v1.8.2) using the swap-folders method; data and old folder kept for rollback | changes the live site | US$0 | cPanel login | Yes | **Essential** to use v3.1 |

## B. Data and privacy decisions

| # | Feature | What it does | Why your approval is needed | Cost | Credentials | Existing services? | Need |
|---|---|---|---|---|---|---|---|
| 5 | **Policy: encrypted official documents on a commercial host abroad** | answers whether encrypted copies may be kept on GoDaddy's shared servers outside Cambodia | an organisational / legal question, not a technical one; the server cannot read the files, but it holds them | — | — | — | **Essential** before #6 |
| 6 | **Turn on cloud sync on the live site** | encrypted sync of documents, notes, calendar, drafts between the tablet, iPad, iPhone; recovery code | stores encrypted data on the server; depends on #5 | US$0 (uses the hosting disk; capped by `sync_quota_mb`) | none new (a config line); a recovery code you keep on paper | Yes — the hosting check (⚙) must show *Ready for sync ✓*; inode limit to be read in cPanel | Optional |
| 7 | **Move real documents into sync** | the real library starts syncing | data safety; done only after #6 has worked with synthetic data and a recovery test has passed; local copies are never deleted first | US$0 | — | Yes | Optional (needed only with #6) |
| 8 | **Meeting recording** — approved **for staging tests only** (synthetic conversations) | records meeting audio on the device (encrypted, never uploaded), with time marks | consent and privacy; the microphone permission is opened for this site only | US$0 | none (one config line + one header line) | Yes | Optional |
| 9 | **Signed updates** | installed apps refuse a new version unless it is signed with your key (detects tampered program files — not a full guarantee, see SECURITY-ARCHITECTURE §7a) | you must keep the private key safe offline; losing it forces reinstalling on each device | US$0 | a key pair you generate on your own computer (`tools/sign-release.mjs --gen-key`) | Yes | Optional (recommended once stable) |
| 10 | **Official public holiday list** | marks Cambodian holidays in the calendar and warns when a meeting falls on one | lunar holidays change each year; only an official list should be used (the app never guesses) | US$0 | none | Yes — import screen is built | Recommended |

## C. Features that need an outside library or service

| # | Feature | What it does | Why your approval is needed | Cost | Credentials | Existing services? | Need |
|---|---|---|---|---|---|---|---|
| 11 | **PDF tools** (merge, split, rotate, stamps, visual signature) | edits PDFs on the device | adds a third-party open-source library (pdf-lib, MIT licence, hosted on our own server) | US$0 | none | Yes | Optional |
| 12 | **Word in-place editing / PowerPoint** | edit an existing .docx keeping its tables and images; generate slides | third-party libraries; full Word fidelity cannot be promised | US$0 for open-source libraries | none | Yes | Optional |
| 13 | **Google Docs / Drive import** | pick one file from Google Drive (built and tested with stand-ins; off) | you create a Google Cloud project; the chosen file passes through Google's sign-in | US$0 | Google OAuth client ID, API key, project number | Needs a Google account | Optional |
| 14 | **Questions by voice** | speak a question instead of typing | the browser sends the audio to its vendor (Google / Apple) for recognition | US$0 | none | Yes | Optional |
| 15 | **Khmer speech-to-text, speaker separation, live translation** | turns recordings into text | sends audio to a speech company; must not interfere with live.chandyhack.com | per-minute charges (to be priced before any decision) | that company's API key | **No** — new service | Optional |
| 16 | **Reminders when the app is closed** | phone notifications even when the app is not open | needs Web Push keys and a scheduled job on the hosting; notification timing passes through Apple / Google push services (content can be encrypted) | US$0 | push key pair (generated on the server); a cPanel cron job | Mostly — cron must be available on the plan; iPhone needs iOS 16.4+ with the app installed | Optional |
| 17 | **Google / Outlook calendar, Gmail / Outlook mail, OneDrive / Dropbox** | two-way calendar, mail-to-document, cloud folders | data leaves to those companies; each needs an app registration | US$0 for registration | OAuth apps per service | **No** — accounts with each company | Optional |
| 18 | **Telegram reminders** | reminder messages in Telegram | meeting titles would go to Telegram | US$0 | a Telegram bot token | **No** | Optional |
| 19 | **Native store apps** (iOS / Android / Windows) | apps in the App Store / Play Store | developer accounts and store review | Apple US$99 / year; Google Play US$25 once | developer accounts | **No** | Optional (the installed web app covers the needs today) |

Each feature in section C (and the 2 partial ones) is explained on its own — purpose, cost, credentials, free
alternative — in `docs/REMAINING-FEATURES.md`.

**Paid AI evaluations:** none will be run without your explicit approval, including on staging (DECISIONS #3).

## D. Notes from this round of checks

- **Live site (read-only, public checks only, 4 Dec 2026):** `tools/verify-live.sh https://chandyhack.com` → 38 OK,
  0 failed, version 1.8.2, private folders not reachable, AI endpoint refuses unsigned requests. One warning —
  "http:// does not redirect to https://" — could **not** be confirmed from the development machine, whose network
  only allows HTTPS; please check once in a browser by typing `http://chandyhack.com` (cPanel → Domains → *Force
  HTTPS Redirect* if it does not switch to https).
- **Hosting capacity:** PHP extensions, upload limits, disk as PHP sees it, SQLite (with a real write/read test) and
  the app's own file count are now shown in ⚙ → *Check the server*. The inode (file-count) limit and the cPanel disk
  quota are visible only in cPanel → *Statistics*. No cPanel access was available to the developer, so the real
  figures are still to be read — step 3.5 of the staging plan.
