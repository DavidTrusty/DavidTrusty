# Update chandyhack.com to ChandyDocument v3.4.3 (cross-device sync fix): prompt for the hosting session

## Why this update
On 7 December 2026 the owner reported that the Windows computer had 6 documents and 1 folder, while the iPhone
showed nothing. What was checked without credentials:

- `https://chandyhack.com/api/session.php` returns `"version":"3.4.1"`. The v3.4.2 update (stay signed in, sync
  everything) was **never deployed**.
- In v3.4.1, a device that is not connected to sync never creates a library. That matches the iPhone's ~1 KB.
- The chip said "Saved" whenever the **local** save had finished. It said nothing about the server, so "Saved" on
  Windows was not proof of an upload.
- `sync_enabled` is `false` in the sample configuration. Whether the live `config.php` has it on is unknown, because
  only the hosting session can look. v3.4.3 makes it visible: `session.php` now returns `"syncEnabled":true|false`
  and nothing more.

v3.4.3 contains all of v3.4.1 and v3.4.2, plus:

- An honest sync chip, which shows exactly one of these: *Not syncing*, *Saved on this device only*,
  *Uploading to cloud…*, *Downloading from cloud…*, *Changes waiting*, *Fully synced* (only after the server has
  acknowledged every change), *Offline*, *Sync problem*, or *Other devices cannot join yet*.
- A device that is signed in but not connected (a remembered device, or sync switched on later) offers **once** to
  connect, and asks for the ChandyDocument password one time. There are no codes and no extra passwords.
  Documents on both sides are merged, and nothing is deleted.
- **Settings → Sync details** shows: documents on this device, documents in the cloud, encrypted records on the
  server, waiting to upload, waiting to download, not synced (and why), connected devices, last successful sync,
  and last error.
- A check every 30 seconds while the app is open, so a new document reaches other devices within about a minute.
- The unfinished Claude connector (now planned for v3.6) is **off** (`claude_connector` defaults to false). Its endpoints
  answer 404 and its Settings section stays hidden.

There is no database change. Existing documents, folders and keys are not changed. The server still stores
ciphertext only.

## Before you start, on your own devices (≈ 5 minutes)
1. On the **Windows computer** (the one with the 6 documents): ⚙ → **Backup** → save the `.masbackup` file in a
   safe place. Do not clear the browser, and do not sign out.
2. From GitHub (branch `claude/pdf-meeting-assistant-uqxz2r`, folder `pdf-meeting-assistant/dist/archive/`),
   download:
   - `pdf-meeting-assistant-v3.4.3.zip` and its `.sha256`;
   - `pdf-meeting-assistant-v3.4.1.zip` (for rollback).

Then copy everything inside the box into the hosting chat.

---

> My web app **ChandyDocument** runs on **chandyhack.com** (GoDaddy cPanel), currently **v3.4.1**. I want to update
> it to **v3.4.3** and make sure sync is switched on. I have `pdf-meeting-assistant-v3.4.3.zip` and the rollback
> `pdf-meeting-assistant-v3.4.1.zip`. Guide me one step at a time, and wait for my "done" before each next step.
>
> **Rules — do not break these:**
> - Change only the chandyhack.com ChandyDocument folder. Do not touch `live.chandyhack.com`, `vb.chandyhack.com`,
>   `dnethmanagement.com` or any other site, folder, database, cron job or email.
> - No account-wide PHP or hosting changes. Buy nothing.
> - Never ask me to paste a password or API key into the chat. Never show me lines of `config.php`, except the
>   one `sync_enabled` line in step 4.
> - **Delete nothing.** Copy, never move, anything from `storage/` or `app/config.php`. Keep every old folder.
>
> **Step 1 — Find the app folder (look only).** In File Manager, find chandyhack.com's ChandyDocument folder (it
> contains `app/`, `public/` and `storage/`). Tell me:
> - its full path (called `LIVE` below);
> - the version shown at `https://chandyhack.com/api/session.php`;
> - the free disk space;
> - whether `LIVE/storage/sync/index.sqlite` exists, and its size.
>
> If the version is not 3.4.1, stop and tell me.
>
> **Step 2 — Server backup.** Select `LIVE/app/config.php` and the whole `LIVE/storage/` folder → *Compress* →
> ZIP. Name it `chandydocument-backup-before-v3.4.3-<today>.zip` and save it **outside** `public/`. Download it
> and tell me its size.
>
> **Step 3 — Upload next to the live version.** Check the ZIP's SHA-256 against the `.sha256` file. Upload the
> ZIP to the **parent** folder of `LIVE` → *Extract* → rename the new `pdf-meeting-assistant` folder to
> `chandydocument-v3.4.3`.
>
> **Step 4 — Settings and data, then switch.** I close ChandyDocument on all devices. Then, in this order:
> 1. Copy `LIVE/app/config.php` → `chandydocument-v3.4.3/app/config.php`.
> 2. In the **new** `config.php`, find the line containing `'sync_enabled'`. Tell me only that line.
>    - If it says `false`, change it to `'sync_enabled' => true,`.
>    - If there is no such line, add `'sync_enabled' => true,` just before the line containing `'storage_dir'`.
>
>    Change nothing else.
> 3. Copy the **contents** of `LIVE/storage/` (every file and folder, including `sync/` and `news/`) →
>    `chandydocument-v3.4.3/storage/`. Replace `.htaccess` if asked.
> 4. Rename `LIVE` → `chandydocument-v3.4.1-old`, then rename `chandydocument-v3.4.3` → the old `LIVE` name.
> 5. Set permissions: `app/config.php` **600**; `storage/` and its subfolders **700**.
>
> **Step 5 — Check from outside.**
> - `https://chandyhack.com/api/session.php` shows `"version":"3.4.3"` and `"syncEnabled":true`.
> - These must be refused (401, 403 or 404), never downloaded: `https://chandyhack.com/app/config.php` and
>   `https://chandyhack.com/storage/`.
> - `https://chandyhack.com/mcp` must **not** offer a sign-in (the connector is off).
>
> **If anything goes wrong — rollback (≈ 5 minutes, no data loss):**
> 1. Extract `pdf-meeting-assistant-v3.4.1.zip` in the parent folder and rename the result
>    `chandydocument-rollback`.
> 2. Copy the **current** live `app/config.php` and the contents of the **current** live `storage/` into it.
> 3. Rename the live folder → `chandydocument-v3.4.3-rolledback`, then `chandydocument-rollback` → the live name.
>    Set permissions to 600 / 700.
> 4. Check that `session.php` shows 3.4.1.

---

## After the hosting session — check the real devices
Follow `docs/SYNC-CHECK-OWNER-KH.md`: the Windows computer first, then the iPhone. Sync is confirmed only when the
same documents open on both devices, not by a chip or a time stamp alone.

Keep the old folder, the server backup ZIP and the `.masbackup` file for at least two weeks.
