# Update chandyhack.com to ChandyDocument v3.4.0 (daily world briefing) — prompt for the hosting session

v3.4.0 adds **ព័ត៌មានប្រចាំថ្ងៃ**, a Khmer world briefing ready every morning by 06:00. It also contains everything
in v3.3.0/v3.3.1: automatic sync with the sign-in password, and the presiding official in meeting reading.

**This update makes no paid AI calls.** It switches on free headlines only (`news_ai_enabled => false`). Khmer AI
summaries are a separate decision, made after reading `docs/V3.4-NEWS-COSTS.md` (standard ≈ USD 30/month).

## Before you start, on your own devices (≈ 10 minutes)

*If chandyhack.com still runs v3.2.x*, this update also brings v3.3's automatic sync, so do these first:

1. On **each** device that holds documents: sign in → ⚙ → **Backup** → save the `.masbackup` file somewhere safe.
2. Mark confidential official documents as **confidential** or **restricted** (*Details* → classification). They
   stay on their device and are never uploaded.

*If it already runs v3.3.x*, step 1 (backup) is still recommended.

Download from GitHub (branch `claude/pdf-meeting-assistant-uqxz2r`, folder `pdf-meeting-assistant/dist/archive/`):

- New version: `pdf-meeting-assistant-v3.4.0.zip` (+ `.sha256`)
- Rollback version, matching what runs today:
  - from v3.2.0 → `pdf-meeting-assistant-v3.2.1.zip` (**not** v3.2.0, so that devices keep syncing after a rollback)
  - from v3.3.x → `pdf-meeting-assistant-v3.3.1.zip`

Then copy everything inside the box into the hosting chat.

---

> My web app **ChandyDocument** runs on **chandyhack.com**, my production site on GoDaddy cPanel. I want to update it
> to **v3.4.0** and set up its daily news job. I have `pdf-meeting-assistant-v3.4.0.zip` and a rollback ZIP on my
> computer. Guide me step by step, one step at a time, and wait for my "done" before the next step.
>
> **Rules — do not break these:**
> - Change only the chandyhack.com ChandyDocument folder, plus **one** new cron job for it. Do not touch
>   `live.chandyhack.com`, `vb.chandyhack.com`, `dnethmanagement.com` or any other site, folder, database, cron job
>   or email.
> - No account-wide PHP or hosting changes.
> - Never ask me to paste a password or API key into the chat. Never show me lines of `config.php` other than the
>   ones named below.
> - **Delete nothing.** Copy, never move, anything from `storage/` or `app/config.php`. Keep every old folder.
> - Buy nothing. Do **not** set `news_ai_enabled` to true (that is paid processing; I decide it separately).
>
> **Step 1 — Find the app folder (look only).** In File Manager, find chandyhack.com's ChandyDocument folder. It
> contains `app/`, `public/`, `storage/`. Tell me its full path (below: `LIVE`, e.g. `/home/USER/chandydocument`),
> the version shown by `https://chandyhack.com/api/session.php`, and the disk space used and quota. If less than
> 1 GB is free, stop.
>
> **Step 2 — Server backup.** Select `LIVE/app/config.php` and the whole `LIVE/storage/` folder → *Compress* → ZIP
> → `chandydocument-backup-before-v3.4-<today>.zip`, saved **outside** `public/`. Download it to my computer and
> tell me its size.
>
> **Step 3 — Sync setting (look only).** Open `LIVE/app/config.php` with *View* and tell me only whether
> `'sync_enabled' => true` is there. If it is `false` or missing, stop and tell me (sync must be switched on first,
> per `docs/PRODUCTION-FEATURES-HANDOVER.md`).
>
> **Step 4 — Upload next to the live version.** Upload `pdf-meeting-assistant-v3.4.0.zip` to the **parent** folder
> of `LIVE` → *Extract* → rename the new `pdf-meeting-assistant` folder to `chandydocument-v3.4.0`. Check that it
> contains `app/`, `public/`, `storage/` (only `.htaccess` inside), `docs/`.
>
> **Step 5 — Settings and data, then switch (keep it short).** I close ChandyDocument on all devices. Then, in order:
> 1. Copy `LIVE/app/config.php` → `chandydocument-v3.4.0/app/config.php`.
> 2. Copy the **contents** of `LIVE/storage/` (all files and folders, including `sync/` and any `*.sqlite*`) →
>    `chandydocument-v3.4.0/storage/`. Replace `.htaccess` if asked.
> 3. Rename `LIVE` → `chandydocument-<old version>-old`, then `chandydocument-v3.4.0` → the old `LIVE` name.
> 4. Permissions: `app/config.php` **600**; `storage/` and its subfolders **700**.
>
> **Step 6 — Check from outside.** `https://chandyhack.com/api/session.php` shows `"version":"3.4.0"`.
> `https://chandyhack.com/app/config.php`, `https://chandyhack.com/storage/` and
> `https://chandyhack.com/app/bin/news-cron.php` must all be refused (403 or 404), never downloaded or run.
>
> **Step 7 — Switch on the free news collection.** Edit `LIVE/app/config.php` (*Edit*, not *View*). Without showing
> me any other line, add these lines just before the line containing `'storage_dir'` (or, if there is none, just
> before the final `];`):
> ```php
>     'news_enabled'    => true,
>     'news_ai_enabled' => false,
> ```
> If a line `'news_enabled'` already exists, change its value instead of adding a second one. Save. Tell me only
> "added" or "changed".
>
> **Step 8 — Find PHP for cron (look only).** In cPanel → *MultiPHP Manager*, tell me the PHP version of
> chandyhack.com (must be 8.2 or newer). The command-line PHP is normally `/usr/local/bin/php`. If cPanel's *Cron
> Jobs* page shows a different PHP path in its examples, use that one.
>
> **Step 9 — Test the feeds once (free, no AI).** cPanel → *Cron Jobs* → *Add New Cron Job*, "Once Per Minute",
> command (with my real `LIVE` path):
> ```
> /usr/local/bin/php LIVE/app/bin/news-cron.php --check-feeds > LIVE/storage/news-check.txt 2>&1
> ```
> Wait 2 minutes, then **delete this test cron job** (only this one). Open `LIVE/storage/news-check.txt` with *View*
> and tell me which lines say `[ OK ]` (with their `items=` count) and which say `[FAIL]`. It contains only public feed names,
> addresses and counts. (If most fail, stop: the host may block outgoing requests. Tell me what the file says.)
>
> **Step 10 — The real cron job.** *Add New Cron Job*, "Common settings: Every 10 minutes" (`*/10 * * * *`), command:
> ```
> /usr/local/bin/php LIVE/app/bin/news-cron.php > /dev/null 2>&1
> ```
> This is the only permanent cron job to add. Each run decides by itself what is due: the morning collection from
> 05:00 Phnom Penh time and retries until 10:00. It exits immediately when nothing is due, and a lock prevents
> overlapping runs. Tell me "added" with the schedule shown by cPanel.
>
> **Step 11 — First edition now (free).** Add a one-off test the same way as step 9 ("Once Per Minute") with:
> ```
> /usr/local/bin/php LIVE/app/bin/news-cron.php --force > LIVE/storage/news-first.txt 2>&1
> ```
> After 2 minutes, **delete this one-off job**, view `news-first.txt` and tell me what it says. Expect a line with
> `morning:` and `"status":"headlines"`, the number of stories and `feeds_ok` (no AI is used, so the cost is 0). Then I open *ព័ត៌មានប្រចាំថ្ងៃ* in the app.
>
> **Step 12 — Tidy up.** Delete the two text files `LIVE/storage/news-check.txt` and `LIVE/storage/news-first.txt`
> (they are the only files to delete, and you created them). Confirm `Cron Jobs` lists exactly one job for
> ChandyDocument: the every-10-minutes line, plus any jobs that were there before (unchanged).
>
> **If anything goes wrong — rollback (≈ 5 minutes, no data loss):**
> 1. In *Cron Jobs*, delete only the ChandyDocument news job added in step 10.
> 2. Upload the rollback ZIP to the parent folder, extract it, and rename the result `chandydocument-rollback`.
> 3. Copy the **current** live `app/config.php` and the contents of the **current** live `storage/` into it.
>    (The extra `news_*` lines and `storage/news/` are ignored by older versions.)
> 4. Rename the live folder → `chandydocument-v3.4.0-rolledback`, and `chandydocument-rollback` → the live name.
>    Permissions 600 / 700.
> 5. `https://chandyhack.com/api/session.php` shows the old version.

---

## After the hosting session — on your devices

1. Open https://chandyhack.com. When *"a new version is ready"* appears, tap **Update**. It never reloads by itself
   while you read. Sign in.
2. Tap **ព័ត៌មានប្រចាំថ្ងៃ**. Today's edition shows the original headlines (ranked, grouped by event, with links),
   and the page says AI summaries are off. The home screen has a briefing card.
3. Next morning, check that the edition says **ព្រឹត្តិបត្រថ្ងៃនេះ** with an update time before 06:00.
4. The page's ⋯ menu → **Usage** shows spending (0 while AI is off) and the cost estimate.

## Turning on Khmer AI summaries later (owner decision)

Read `docs/V3.4-NEWS-COSTS.md` first. To approve it, give the hosting session this short instruction:

> In `LIVE/app/config.php`, change `'news_ai_enabled' => false` to `true`. Optionally add
> `'news_daily_budget_usd' => 1.50,` and `'news_monthly_budget_usd' => 30.00,` (my chosen limits), and
> `'news_breaking_enabled' => true,` for daytime breaking news. Show me no other line. Then run
> the one-off `--force` job once (as in step 11) and delete it afterwards.

The budget protects against overspending: when it is reached, the briefing continues as headlines only.

Keep the old folder, the server backup ZIP and the `.masbackup` files for at least two weeks.
