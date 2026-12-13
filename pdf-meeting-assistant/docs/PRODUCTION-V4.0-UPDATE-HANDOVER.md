# Update chandyhack.com to ChandyDocument v4.0 (Chandy AI Anywhere): prompt for the hosting session

## What changes on the server

v4.0 adds the compact assistant page (`?assistant=1`) used by the new Android app's "Ask Chandy AI". It also adds
five more AI quick actions (translate, detailed explanation, legal analysis, improve the writing, technical terms)
and the rules for text highlighted in other apps. It includes v3.5.1 (one login).

Nothing else changes:

- No new database, table, setting, cron job or service.
- Same `config.php`, same Claude key and spending limits.
- Same encryption; the server still stores ciphertext only.
- No migration.

The website works exactly as before for browsers. The Android APK is **not** uploaded to the server; it is
installed on the phone from GitHub (`docs/V4.0-ANDROID-INSTALL-AND-UPDATES.md`).

## Before you start (owner, 2 minutes)

1. Download from GitHub (branch `claude/pdf-meeting-assistant-uqxz2r`, folder `pdf-meeting-assistant/dist/archive/`)
   `pdf-meeting-assistant-v4.0.0.zip` and its `.sha256`. Keep the ZIP of the version now live, for rollback.
2. Do not sign out or clear the browser on any device.

Then copy everything inside the box into the hosting chat.

---

> My web app **ChandyDocument** runs on **chandyhack.com** (GoDaddy cPanel). I want to update it to **v4.0.0**. I
> have `pdf-meeting-assistant-v4.0.0.zip` and the ZIP of the version that is live now (for rollback). Guide me one
> step at a time, and wait for my "done" before each next step.
>
> **Rules:**
> - Change only the chandyhack.com ChandyDocument folder (not `live.chandyhack.com`, `vb.chandyhack.com`,
>   `dnethmanagement.com` or anything else).
> - No account-wide PHP or hosting changes. Buy nothing.
> - Never ask me to paste a password or API key. Never show me lines of `config.php` except the `stay_signed_in`
>   line in step 4.
> - **Delete nothing**; copy, never move, anything from `storage/` or `app/config.php`.
>
> **Step 1 — Look only.** Find the ChandyDocument folder (`LIVE`). Tell me its path and the version shown at
> `https://chandyhack.com/api/session.php`. It should be 3.5.0 or 3.5.1. If it is older, stop and tell me.
>
> **Step 2 — Backup.** Compress `LIVE/app/config.php` and the whole `LIVE/storage/` into
> `chandydocument-backup-before-v4.0-<today>.zip`, outside `public/`. Download it and tell me its size.
>
> **Step 3 — Upload.** Check the ZIP's SHA-256 against the `.sha256` file. Upload the ZIP to the **parent** of
> `LIVE`, extract it, and rename the new `pdf-meeting-assistant` folder to `chandydocument-v4.0.0`.
>
> **Step 4 — Settings, data, switch.**
> 1. Copy `LIVE/app/config.php` → `chandydocument-v4.0.0/app/config.php`.
> 2. In the new `config.php`, look for a line containing `'stay_signed_in'`. Tell me only that line.
>    - No such line: change nothing (stay signed in is on by default).
>    - `'stay_signed_in' => false,`: change it to `true`.
> 3. Copy the **contents** of `LIVE/storage/` → `chandydocument-v4.0.0/storage/` (replace `.htaccess` if asked).
> 4. Rename `LIVE` → `chandydocument-previous`, then rename `chandydocument-v4.0.0` → the old `LIVE` name.
> 5. Permissions: `app/config.php` **600**; `storage/` and its subfolders **700**.
>
> **Step 5 — Check from outside.**
> - `https://chandyhack.com/api/session.php` shows `"version":"4.0.0"`, `"syncEnabled":true` and
>   `"staySignedIn":true`.
> - `https://chandyhack.com/?assistant=1#t=test` shows a small "Chandy AI" window (after sign-in) with the word
>   "test" as the selected text. Close it without asking anything.
> - `app/config.php`, `storage/` and `storage/sync/index.sqlite` are refused (403/404).
>
> **Rollback (about 5 minutes, no data loss):**
> 1. Rename the live folder → `chandydocument-v4.0.0-rolledback`.
> 2. Rename `chandydocument-previous` → the live name.
> 3. Copy the current `storage/` contents back into it (documents saved since the update are in there).
> 4. Set permissions to 600 / 700.
> 5. Check `session.php`.

---

## After the update (owner)

1. On each device, open https://chandyhack.com and tap **Update** if asked. Documents and folders are unchanged.
2. Install the Android app: `docs/V4.0-ANDROID-INSTALL-AND-UPDATES.md` §1. Then work through the device checklist
   in §5 and send the results to the next Claude Code session.
3. iPhone (optional): create the Shortcut described in `docs/V4.0-CHANDY-AI-ANYWHERE.md` §7.
