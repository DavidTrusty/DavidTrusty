# ChandyDocument v3.2 — secure staging plan

**Staging address (once created): https://staging.chandyhack.com**

**Status: ready to execute; the cPanel steps need the owner (or a helper with the cPanel login).** On 4 Dec 2026 the
developer's environment could not reach cPanel (port 2083 is refused by its network, and `staging.chandyhack.com` does
not exist in DNS yet), and the cPanel login is a whole-account key that also controls live.chandyhack.com,
vb.chandyhack.com and dnethmanagement.com — it should not be handed to a development environment. Everything else is
prepared: the package, the settings below, the checks, and the device checklist (`docs/STAGING-DEVICE-CHECKLIST.md`).
The live site (chandyhack.com, v1.8.2) is not touched by any step.

**Never touched by any step:** chandyhack.com's live folder and data, live.chandyhack.com, vb.chandyhack.com,
dnethmanagement.com, any other site, database or account-wide PHP / hosting setting.

Cost: **US$0** extra for hosting (a subdomain and its free AutoSSL certificate are included in cPanel plans). AI use is
billed to the existing Anthropic account as usual — the staging copy has its own, lower budget cap (step 3).

---

## 1. Why a staging copy is safe on the same account

| Concern | How it is kept apart |
|---|---|
| Live data | staging has its **own folder** and its **own empty `storage/`**; it never reads the live `storage/` |
| Devices' saved documents | a different address (`staging.chandyhack.com`) is a different *origin*: browsers keep a completely separate encrypted library, separate sign-in and separate service worker. Using staging on the owner's tablet cannot change or erase the live library on the same tablet |
| PHP settings | the app's `.user.ini` / `.htaccess` live **inside its own folder** and apply only there; no account-wide change is needed |
| Disk space shared with the other sites | `sync_quota_mb` caps staging's encrypted sync storage (step 3: 2 GB) |
| AI cost | separate `usage.json` in staging's storage → its own daily / monthly cap |
| Search engines / strangers | password sign-in on every page; `X-Robots-Tag: noindex` and `robots.txt` already shipped; optional cPanel *Directory Privacy* (step 2.4) |
| Sign-in cookies | the session cookie is `__Host-mas`: browsers bind it to the exact host and refuse a Domain attribute, so a staging sign-in is never sent to chandyhack.com and the reverse (the live v1.8.2 uses the same rule) |
| App caches | the service worker and its caches belong to one origin; staging updates never touch the installed live app |
| Encryption keys | the on-device library key comes from the staging password and lives in staging's own browser storage; the sync recovery code made on staging is a new one; the server never holds a readable key on either site |
| Confidential documents | **synthetic documents only** on staging (self-made test letters, or the synthetic test set in the repository's `tests/fixtures/` — it is not in the release ZIP) |

## 2. Create the subdomain (≈ 15 min, cPanel)

1. cPanel → **Domains** → *Create a new domain* → `staging.chandyhack.com`; untick "share document root"; document root
   e.g. `staging.chandyhack.com/public` (its own new folder). Confirm the name is **not** one of the subdomains listed
   above.
2. cPanel → **SSL/TLS Status** → *Run AutoSSL* and wait until the new subdomain shows a valid certificate (HTTPS is
   required for install, camera, microphone and the encrypted storage).
3. cPanel → **MultiPHP Manager** → set **only** `staging.chandyhack.com` to PHP 8.2 or newer (this setting is
   per domain; do not change the account default or other domains).
4. *(Optional)* cPanel → **Directory Privacy** on the staging folder → a second username/password in front of the
   app. Note: an installed iPhone app may ask for it again after a restart; skip this if it gets in the way.

## 3. Install the release (≈ 15 min)

1. Check the package: `sha256sum -c dist/archive/pdf-meeting-assistant-v3.2.0.zip.sha256`.
2. File Manager → upload the ZIP into the **staging** folder only → *Extract*.
3. Copy `app/config.sample.php` to `app/config.php` **in the staging folder** and set:

   | Setting | Staging value | Why |
   |---|---|---|
   | `anthropic_api_key` | the existing key (copy from the live `config.php`, never into chat or email) | real AI answers |
   | `storage_dir` | the staging folder's own `storage` (default is fine) | never the live one |
   | `daily_budget_usd` / `monthly_budget_usd` | `1.00` / `10.00` | cost cap for testing |
   | `sync_enabled` | `true` | test cloud sync with synthetic data |
   | `sync_quota_mb` | `2048` | protects the shared disk |
   | `allow_recording` | `true` (approved for staging tests with synthetic conversations, 4 Dec 2026) | consent: the browser still asks every time |
   | `usage_log_months` | `24` (default) | retention of the metadata-only usage logs |
   | `setup_key` | a new random value | one-time setup |
   | `google_*` | leave empty unless DECISIONS #9 is approved | — |

   Then `chmod 600 app/config.php`, `chmod 700 storage`.
   For recording, also edit **the staging folder's own** `public/.htaccess`, line `Permissions-Policy`: change
   `microphone=()` to `microphone=(self)`. This file applies only inside the staging folder.
4. Open `https://staging.chandyhack.com/setup.php`, enter the setup key, set a **different** password from the live
   site.
5. Sign in → ⚙ → **Check the server** (read-only). Expected: PHP ≥ 8.2, SQLite ✓ with write/read ✓ and WAL ✓, private data folder
   outside the public folder, **Ready for sync ✓**. Note the disk and file figures, then compare with cPanel →
   *Statistics* (Disk usage, **File usage / inodes**) — PHP cannot see the inode limit. Send these numbers to the
   developer (they contain no secrets).
6. From any computer: `tools/verify-live.sh https://staging.chandyhack.com` (public checks, no AI request), then
   `MAS_PASSWORD='…' tools/verify-live.sh https://staging.chandyhack.com` (one real ≈ US$0.01 AI request and the
   streaming check). The password is read from the environment and not stored.

### 3a. cPanel capacity check (read-only, 5 min) — fill in and send to the developer

| Figure | Where in cPanel | Value | Enough for staging? |
|---|---|---|---|
| Disk quota and used | right-hand *Statistics* → Disk Usage | ___ of ___ | needs ≈ 0.1 GB for the app + up to 2 GB sync (capped) |
| File usage (inodes) and limit | *Statistics* → File Usage | ___ of ___ | the app adds ≈ ___ files (shown in ⚙ *Check the server*); sync adds a few hundred files for a synthetic library |
| PHP version for staging | *MultiPHP Manager* | ___ | 8.2 or newer |
| PHP extensions | ⚙ *Check the server* (lists them) | ___ | pdo_sqlite, sodium, curl, mbstring, openssl, json |
| Upload / post limits | ⚙ *Check the server* | ___ / ___ | ≥ 1 MB (sync sends 1 MB pieces) |
| SQLite write/read + WAL | ⚙ *Check the server* | ✓ / ✗ | ✓ |
| PHP JIT | ⚙ *Check the server* → *PHP JIT* | off / on | **off** (the usual hosting default). In testing, PHP 8.2 with JIT on crashed while streaming AI answers. If it shows *on*: in cPanel → *MultiPHP INI Editor* choose **staging.chandyhack.com only** and set `opcache.jit = disable` — never the whole account |
| Cron jobs available | *Cron Jobs* (look only; nothing is added) | yes / no | only for the future "reminders when closed" feature |

If disk or inodes are close to the limit, stop and tell the developer before turning sync on.

### 3b. Synthetic holiday list for the calendar test

Paste in Calendar → ⋯ → Holidays → Add (these are **made-up test days**, not official holidays):

```
# SYNTHETIC test list — not official
2026-12-21 SYNTHETIC Test Holiday One
2026-12-28..2026-12-30 SYNTHETIC Three Test Days
```

## 4. Real-device test script (synthetic documents only, ≈ 2 h)

The full, organised checklist is **`docs/STAGING-DEVICE-CHECKLIST.md`** (7 sessions, per device). The summary below
is kept for reference.

Devices: the Android tablet with stylus, an iPad, an iPhone, and a Windows/ChromeOS computer if available. Tick each line
in `docs/DEVICE-CHECKLIST.md`; the items below are the ones that could **not** be tested in the development browsers.

| Area | What to do | Expected |
|---|---|---|
| Install | add to home screen on each device | opens full-screen; works offline after first use |
| Real AI | circle a paragraph; Compare; Ask AI; handwriting question | real answers in Khmer; cost visible in ⚙ → usage |
| Whole-library AI | import 10–20 synthetic letters → Knowledge Centre question; a project question | citations open the right page; "not found" when the answer is not there |
| OCR | scan a printed synthetic page with the camera; import a photo | Khmer + English text found by search; note seconds per page and device warmth |
| Recording *(if approved)* | record 2 minutes with two people; add marks | the browser asks for the microphone first; the red bar is always visible; playback from a mark |
| Cloud sync | tablet: ⚙ → Turn on sync, save the recovery code on paper; iPad: join with the code | documents, notes, meetings, drafts and holidays appear on both; edit on both offline, then online → no loss, conflicts listed |
| Sync recovery | on a third browser, join using only the recovery code | everything restores; ⚙ → *Check backup / recovery code* passes |
| Remove device | from the tablet remove the iPad | iPad stops syncing and keeps its copy |
| Backup | ⚙ → Backup → the file is verified before saving; restore on a spare browser profile | counts match |
| Calendar | reminders 1 h / 30 min before; "time to leave"; holidays list | notifications while the app is open; iPhone: only when open (the app says so) |
| Writing | draft with header/footer/logo → Word export; open in **Microsoft Word** | header, footer, page numbers and logo appear (first check in real Word) |
| Print | draft → Print → Save as PDF on tablet and iPad | Khmer correct; Safari prints without margin header/footer (known limit) |
| Windows | install from Edge/Chrome → right-click a PDF → *Open with ChandyDocument* | opens in the existing window |
| Updates | after a small re-upload, open the app during reading | "new version ready" shown; no forced reload |
| Security | wrong password 5×; ⚙ → access history; sign out everywhere | lockout; history lists devices; other devices signed out |

Record results in a copy of the checklist; failures go back to the developer with the device, browser and steps.

## 5. Monitoring during the test

- ⚙ → usage line (AI cost so far): compare against the 1 US$ daily cap.
- ⚙ → **Security events / access history**: only your own devices should appear.
- cPanel → *Disk usage* of the staging folder (sync storage is encrypted pieces in `storage/sync/`).
- `storage/logs/usage-YYYY-MM.log` holds metadata only (time, model, tokens, cost) and no document text by design; open one to confirm.

## 6. Finish or keep

- **Keep** (recommended): staging stays for testing future updates; it holds only synthetic data. Set
  `sync_enabled => false` and `allow_recording => false` between tests if preferred.
- **Remove**: on each device, sign out and remove the staging app from the home screen; then cPanel → Domains → remove
  `staging.chandyhack.com` and delete its folder. The live site is unaffected either way.

## 7. After staging passes

Production deployment follows `docs/DEPLOYMENT-ROLLBACK-PLAN.md`, **only with the owner's explicit approval**. Turning
on sync for the live library and migrating real documents are separate approvals (DECISIONS #1 and #2); real
documents stay on the devices until a sync and recovery check has passed with them, and local copies are never deleted
before that.
