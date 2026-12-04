# ChandyDocument v3.2.0 — staging handover (for the hosting / cPanel session)

**Package:** `dist/archive/pdf-meeting-assistant-v3.2.0.zip` (40 MB, 6,887 files)
**SHA-256:** `910612e9249459d1fd936e680f1e097891a5408028a337cf60292cedf1e7a563`
**Download:** https://github.com/DavidTrusty/DavidTrusty/raw/claude/pdf-meeting-assistant-uqxz2r/pdf-meeting-assistant/dist/archive/pdf-meeting-assistant-v3.2.0.zip
**Full steps with reasons:** `docs/STAGING-PLAN.md` §2–3b · **Device tests:** `docs/STAGING-DEVICE-CHECKLIST.md`

The ZIP contains no `config.php`, no keys, no passwords, no documents and no test fixtures. Its `storage/` folder holds
only a protective `.htaccess` file.

---

## Prompt to paste into the other Claude session

> You are helping me set up an **isolated staging copy** of my web app ChandyDocument v3.2.0 on my existing GoDaddy
> cPanel hosting, at **https://staging.chandyhack.com**. I will do the clicks in cPanel. Guide me step by step, wait for
> my confirmation after each step, and tell me what to check.
>
> **Hard rules — never break these:**
> - Do **not** touch production (`chandyhack.com`, currently v1.8.2), its folders, its `config.php` or its data.
> - Do **not** touch `live.chandyhack.com`, `vb.chandyhack.com`, `dnethmanagement.com` or any other domain, subdomain,
>   database or folder.
> - Change **no account-wide setting**. PHP version and PHP ini changes are made for `staging.chandyhack.com` only
>   (MultiPHP Manager / MultiPHP INI Editor, domain selected).
> - Never ask me to paste a password, API key or setup key into the chat. I type them only into cPanel or the app.
> - Buy nothing, and enable no paid add-on.
> - Use only **synthetic** test documents on staging, never real official documents.
> - Delete nothing that already exists on the account.
>
> **Steps:**
> 1. **Capacity check, read-only.** In cPanel Statistics, note disk used / quota and file usage (inodes) / limit. Stop
>    and tell me if less than 3 GB of disk or less than 20,000 inodes are free.
> 2. **Subdomain.** Domains → Create a new domain → `staging.chandyhack.com`, with its own new document root:
>    `staging.chandyhack.com/pdf-meeting-assistant/public`. Do **not** share the main domain's document root.
> 3. **HTTPS.** SSL/TLS Status → Run AutoSSL. Wait for a valid certificate on the staging subdomain.
> 4. **PHP, staging only.** MultiPHP Manager → set only `staging.chandyhack.com` to PHP 8.3 (or 8.2). MultiPHP INI
>    Editor → choose `staging.chandyhack.com` → make sure `opcache.jit` is `disable` (or JIT buffer 0).
>    Reason: PHP 8.2 with JIT on crashed while streaming AI answers in testing.
> 5. **Upload.** File Manager → open the folder `staging.chandyhack.com` → upload `pdf-meeting-assistant-v3.2.0.zip` →
>    Extract. This creates `staging.chandyhack.com/pdf-meeting-assistant/` with `app/`, `public/`, `storage/`,
>    `tools/`, `docs/`. Check that `public/index.php` is at the document root set in step 2. Then delete the uploaded
>    ZIP file (only that file).
> 6. **Configuration.** In `pdf-meeting-assistant/app/`, copy `config.sample.php` to `config.php` and edit it:
>    - `anthropic_api_key`: the existing Claude API key. I copy it myself from my records; never paste it into chat.
>    - `daily_budget_usd` = `1.00`, `monthly_budget_usd` = `10.00`.
>    - `sync_enabled` = `true`, `sync_quota_mb` = `2048`.
>    - `allow_recording` = `true`.
>    - `usage_log_months` = `24`.
>    - `setup_key`: a new long random value that I make up.
>    - Leave `storage_dir` at its default (this copy's own `storage/`). Leave every `google_*` setting empty.
>
>    Then set permissions: `config.php` → 600, `storage/` → 700.
> 7. **Microphone (staging only).** In `pdf-meeting-assistant/public/.htaccess` (this staging copy only), change
>    `microphone=()` to `microphone=(self)` in the `Permissions-Policy` line.
> 8. **First sign-in.** Open `https://staging.chandyhack.com/setup.php`, enter the setup key, and choose a staging
>    password that is **different** from the live site's.
> 9. **Server check.** Sign in → ⚙ Settings → *Check the server*. Expected: PHP ≥ 8.2, HTTPS ✓, SQLite ✓
>    (write/read ✓, WAL ✓), storage outside the public folder, **Ready for sync ✓**, **PHP JIT ✓ off**. Tell me any ✗.
> 10. **Isolation check.** Open the live site and confirm it is still v1.8.2 and still works exactly as before.
> 11. Report the capacity figures and the server-check results to me. No secrets are in them.
>
> **If something fails:** stop, and do not try fixes that change other sites or account-wide settings. To remove
> staging completely, delete the `staging.chandyhack.com` folder and the subdomain. Production is unaffected
> either way.

---

## Known state at handover

- **Automated testing (stopped here at the owner's request):**
  - Chromium: all suites affected by v3.2 pass.
  - Staging rehearsal of this ZIP: 24/24.
  - WebKit (iPhone/iPad engine) on GitHub Actions: 35/36 (PHP 8.3) and 34/36 (PHP 8.2) before the last two fixes,
    which are in this ZIP. The final run (Actions run 47345736621) was left to finish on its own and was not reviewed.
- **No open security, data-loss, encryption or crash issue in the application.** The only crash found was the PHP 8.2
  JIT test server (a hosting setting, step 4).
- **Minor items for device testing:** see the table in `docs/TESTING-REPORT.md`, v3.2 section.
- **Not done, needs approval:** production deployment, migration of real documents, paid model evaluations, and the
  13 unimplemented features (`docs/REMAINING-FEATURES.md`).
