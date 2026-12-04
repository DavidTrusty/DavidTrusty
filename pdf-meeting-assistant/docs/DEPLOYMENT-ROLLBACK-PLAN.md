# ChandyDocument v3.0 — deployment and rollback plan

> **v3.3.0 update (v3.2.0 is live):** use `docs/PRODUCTION-V3.3-UPDATE-HANDOVER.md` and `docs/V3.3-ACCOUNT-SYNC.md` §6.
> Package `dist/archive/pdf-meeting-assistant-v3.3.0.zip`; rollback package `dist/archive/pdf-meeting-assistant-v3.2.1.zip`
> (not v3.2.0 — see §5 of that document). The plan below is kept for reference.

**Status: prepared, not executed.** Production deployment to chandyhack.com happens only after the owner's explicit
approval. Nothing in this plan touches dnethmanagement.com, live.chandyhack.com, vb.chandyhack.com or any other site,
database or account-wide PHP/hosting setting.

Package: `dist/archive/pdf-meeting-assistant-v3.2.0.zip` (release candidate) (built by `tools/make-release-zip.sh`; contains no `config.php`, no
`storage/`, no keys, no test fixtures). Its SHA-256 is in `dist/archive/pdf-meeting-assistant-v3.2.0.zip.sha256`; check it with `sha256sum -c` before uploading.

## 0. Before the day (owner + helper, ≈ 30 min)

1. Read `docs/V3.0-FEATURE-COMPLETION.md` — what is tested, simulated, or waiting for approval.
2. Decide which optional features stay **off** (recommended for the first week): sync (`sync_enabled`), meeting
   recording (`allow_recording`), Google Drive keys. v3.0 works fully with all of them off.
3. Choose a quiet time (no meeting that day).

## 1. Complete backups (nothing is deleted at any step)

1. **Each device:** sign in → ⚙ → *Backup* → save the encrypted `.masbackup` file to a second place (computer or USB).
   Open ⚙ → *Restore* on a spare browser profile to check the file is accepted (it asks for the password and shows
   the count of documents) — then close that profile without restoring if not needed.
2. **Server:** cPanel → File Manager → compress the current application folder **including** `app/config.php` and
   `storage/` into `chandydocument-before-v3-<date>.zip`; download it. (If sync is already on, `storage/sync/` holds
   the encrypted library — keep this archive until v3.0 has run for at least two weeks.)
3. Write down the current version shown in ⚙ (expected 2.0.x).

## 2. Data integrity baseline

On the main tablet, note: number of documents in the library, number of meetings in the calendar, a sample document
with annotations (open it, check the marks and AI cards). After the update the same numbers must appear.
(The app keeps all data in the device's encrypted storage; an update replaces only program files.)

## 3. Staging verification (recommended, no extra cost)

1. Create a separate subdomain, e.g. `staging.chandyhack.com` (cPanel → Domains), with its **own** folder and its
   own empty `storage/`. It must not reuse the live folder or live data.
2. Upload and extract the v3.0 ZIP there; copy `app/config.php` from the live site **and change** `storage_dir` to
   the staging folder; set a different password via `setup.php`.
3. Run ⚙ → *Hosting check* (or `php app/bin/check-env.php --api`), then with **synthetic** documents only: import a
   PDF and a photo, circle a paragraph (one real AI answer), make a meeting, a task and a draft, export Word, lock and
   sign in again, make and restore a backup.
4. Run `tools/verify-live.sh https://staging.chandyhack.com` (header and endpoint checks; makes no AI request).
5. Delete the staging subdomain afterwards or keep it for future updates (it holds only synthetic data).

## 4. Migration procedure (the live site)

1. Upload the ZIP **next to** the live folder and extract it as a new folder (e.g. `chandydocument-v3`).
2. Copy `app/config.php` and the whole `storage/` folder from the live folder into the new one (copy, never move).
   New settings in v3.0 default to off; nothing needs to be added to `config.php`.
3. Swap folder names (live → `chandydocument-v2-old`, new → live name). The site switches in one step; the old folder
   stays untouched for rollback.
4. Open the site on the tablet: the app shows "a new version is ready" and updates **when the owner chooses** (it
   never reloads during reading or a meeting). No browser data needs to be cleared.
5. Sign in; check the version (3.1.0), the document and meeting counts from step 2, the sample document.

## 5. Security checks after the switch

- `tools/verify-live.sh https://chandyhack.com` → HTTPS redirect, HSTS, CSP, `X-Frame-Options`, `Permissions-Policy`
  (microphone off unless recording was approved), `app/` and `storage/` not reachable from the web, `config.php` not
  downloadable, API endpoints refuse requests without sign-in and CSRF token.
- cPanel → check `app/config.php` permission is 600 and `storage/` is 700.
- Sign in with a wrong password once and confirm the message; sign in correctly.

## 6. Rollback (any time, ≈ 5 minutes, no data loss)

1. Swap the folder names back (`chandydocument-v2-old` → live name). `config.php` and `storage/` in the old folder
   are exactly as they were before the update.
2. Devices: open the site; the service worker installs the older program files. The encrypted library format is
   backward compatible (tested: a v1.8 backup restores in v1.7.0; v3.0 adds only new optional records such as
   `work` and `write`, which older versions ignore). Projects, tasks and drafts made in v3.0 stay stored on the
   device and reappear if v3.0 is installed again.
3. If a device shows any problem: ⚙ → *Restore* the `.masbackup` from step 1.
4. If sync was turned on during v3.0 and the rollback target has no sync: turn sync off first in ⚙ (local data is
   kept); the server copy remains in `storage/sync/` untouched.

## 7. After deployment

- Keep `chandydocument-v2-old`, the server archive and the device backups for at least two weeks.
- Watch ⚙ → usage for the first days (AI cost against the estimates in `docs/COST-REPORT.md`).
- Carry out the outstanding physical-device checks (`docs/DEVICE-CHECKLIST.md`): offline opening on iPad, OCR speed,
  reminders, fingerprint unlock, recording if approved.
- Switching on sync with real documents is a separate, approved step (`docs/SYNC-GUIDE-KM.md`), after a fresh backup.
