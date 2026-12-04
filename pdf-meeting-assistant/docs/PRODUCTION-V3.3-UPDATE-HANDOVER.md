# Update chandyhack.com to ChandyDocument v3.3.0 — prompt for the hosting session

**Before you start, on your own devices (≈ 10 minutes):**

1. On **each** device that holds documents: sign in → ⚙ → **Backup** → save the `.masbackup` file somewhere safe
   (computer or USB stick). This is your safety net, and nothing below deletes anything.
2. Open the confidential official documents → *Details* → set classification to **confidential** or **restricted**.
   v3.3 does **not** upload documents with these labels (they stay on that device). Everything else will be uploaded,
   encrypted, the first time you sign in with v3.3.
3. Your sign-in password now also protects the cloud library. If it is short or used elsewhere, change it **after**
   the update (⚙ → *Change password*, at least 12 characters).

Download from GitHub (raw links):

- New version: `pdf-meeting-assistant/dist/archive/pdf-meeting-assistant-v3.3.0.zip` (+ `.sha256`)
- Rollback version: `pdf-meeting-assistant/dist/archive/pdf-meeting-assistant-v3.2.1.zip` (+ `.sha256`). Keep it
  ready. It is v3.2.0 with one fix so that devices keep syncing after a rollback. **Do not roll back to v3.2.0.**

Then copy everything inside the box into the other Claude chat.

---

> My web app **ChandyDocument** (currently **v3.2.0**) runs on **chandyhack.com**, my production site on GoDaddy
> cPanel. I want to update it to **v3.3.0**, which makes sync automatic: sign in and every device shares the same
> encrypted library. I have the ZIP `pdf-meeting-assistant-v3.3.0.zip` on my computer, and the rollback ZIP
> `pdf-meeting-assistant-v3.2.1.zip`. Guide me step by step, one step at a time, and wait for my "done" before the
> next step.
>
> **Rules — do not break these:**
> - Change only the chandyhack.com ChandyDocument folder. Do not touch `live.chandyhack.com`, `vb.chandyhack.com`,
>   `dnethmanagement.com` or any other site, folder, database or email.
> - No account-wide PHP or hosting changes.
> - Never ask me to paste a password or API key into the chat.
> - **Delete nothing.** Copy, never move, anything from `storage/` or `app/config.php`. Keep every old folder.
> - Buy nothing.
>
> **Step 1 — Find the app folder (look only).** In File Manager, find the folder that holds chandyhack.com's
> ChandyDocument. It contains `app/`, `public/` and `storage/`. Tell me its path and name (below: `LIVE`). Also tell
> me the disk space used and the quota (cPanel *Statistics*). If less than 1 GB is free, stop.
>
> **Step 2 — Server backup.** Select `LIVE/app/config.php` and the whole `LIVE/storage/` folder → *Compress* → ZIP →
> name it `chandydocument-backup-before-v3.3-<today>.zip`, saved **outside** `public/`. Download it to my computer.
> Tell me its size.
>
> **Step 3 — Check the sync setting (look only).** Open `LIVE/app/config.php` with *View* (not Edit) and tell me
> whether `'sync_enabled' => true` is there. **Don't show me or repeat any other lines** (they hold secrets).
> - If it is `true`, go on.
> - If it is `false` or missing, stop here and tell me. Sync must first be switched on with my separate "turn on
>   sync" instructions (`docs/PRODUCTION-FEATURES-HANDOVER.md`, steps 3–4 and 7).
>
> **Step 4 — Upload the new version next to the live one.** Upload `pdf-meeting-assistant-v3.3.0.zip` into the
> **parent** folder of `LIVE` and *Extract*. It creates a folder `pdf-meeting-assistant`; rename it to
> `chandydocument-v3.3.0`. Check it contains `app/`, `public/`, `storage/` (only `.htaccess` inside), `docs/`.
>
> **Step 5 — Bring over the settings and the data (keep the time short).** I will close ChandyDocument on all my
> devices now. Then, straight away and in this order:
> 1. Copy `LIVE/app/config.php` → `chandydocument-v3.3.0/app/config.php`.
> 2. Copy the **contents** of `LIVE/storage/` (every file and folder, including `sync/` and any `*.sqlite`,
>    `*.sqlite-wal`, `*.sqlite-shm` files) → `chandydocument-v3.3.0/storage/`. Say yes to replacing `.htaccess`.
> 3. Rename `LIVE` → `chandydocument-v3.2.0-old`, then rename `chandydocument-v3.3.0` → the old `LIVE` name.
>    (If the domain's document root points straight at `LIVE/public`, renaming keeps it working. If cPanel shows an
>    error, rename back and tell me.)
> 4. Permissions: `app/config.php` **600**, `storage/` **700** (and its subfolders 700).
>
> **Step 6 — Check from outside.** Open `https://chandyhack.com/api/session.php`. It should show `"version":"3.3.0"`.
> Open `https://chandyhack.com/app/config.php` and `https://chandyhack.com/storage/`: both must be refused (403 or
> 404), never downloadable.
>
> **Step 7 — My devices.** Now I sign in on my main device and check it (I'll tell you what I see).
>
> **If anything goes wrong — rollback (≈ 5 minutes, no data loss):**
> 1. Upload `pdf-meeting-assistant-v3.2.1.zip` to the parent folder, extract it, and rename the result
>    `chandydocument-v3.2.1`.
> 2. Copy the **current** live `app/config.php` and the contents of the **current** live `storage/` into it (this
>    keeps anything saved since the update).
> 3. Rename the live folder → `chandydocument-v3.3.0-rolledback`, and `chandydocument-v3.2.1` → the live name.
>    Permissions 600 / 700 as above.
> 4. `https://chandyhack.com/api/session.php` shows version 3.2.1.
>
> If even that fails: rename `chandydocument-v3.2.0-old` back to the live name. It is exactly the site from before
> the update, though without anything saved to the server since then (the devices still have it).

---

## After the hosting session — on your devices

1. **Main device first** (the one with the most documents): open https://chandyhack.com. If it says *"a new version
   is ready"*, tap **Update**; it never reloads by itself while you read. Sign in. Within a minute the top bar shows
   **Saved**. ⚙ → *Sync between devices* shows when it last synced. Check that your documents, notes, meetings and
   tasks are all there.
2. **Each other device:** open the site → *Update* if offered → **just sign in**. No code, no pairing. Its documents
   are merged with the cloud library; nothing on it is deleted. Leave it open for a minute the first time.
3. **Try it:** rename a document on the phone, then open the computer: the change appears by itself (on returning to
   the app, or within 3 minutes).
4. If a device says *"This library was created by an earlier version…"* or *"could not connect with this
   password…"*, sign in once on a device that already synced, then sign in again on this one.
5. If you ever see **"Remove many documents?"** and did not delete them on purpose, choose **Keep**.
6. Recovery codes are still there under ⚙ → *Sync between devices* → **Advanced**, for emergencies (forgotten
   password, every device lost). Making one and keeping it on paper is recommended but optional.

**What stays on each device:** documents marked confidential/restricted, meeting recordings, and device settings
(language, pen, voice). Details: `docs/V3.3-ACCOUNT-SYNC.md`.

Keep `chandydocument-v3.2.0-old`, the server backup ZIP and the `.masbackup` files for at least two weeks.
