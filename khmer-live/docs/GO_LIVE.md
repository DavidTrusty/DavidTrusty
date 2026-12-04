# Going live: live.chandyhack.com (Khmer Live 3.2)

This is a step-by-step guide for the owner. Steps marked **YOU** happen in your own accounts: I do not have, and should not have, your cPanel, Google, Groq or Azure passwords. Do the steps in order. Each part ends with a check, so you know it worked before going on.

> **Deployment needs your explicit approval.** Parts 1–3 only create a subdomain, HTTPS and API keys. They put nothing of Khmer Live on your hosting. Part 4, uploading the package, is the deployment. Do it only when you say "deploy". I cannot log in to cPanel, so you upload the ZIP yourself (about 5 minutes), following the steps below.

Isolation from your other sites (PDF Meeting Assistant, Dneth Apartment, KH GoPay):
- Khmer Live gets its **own subdomain and its own folder**, outside the main site's `public_html`.
- It writes only inside that folder's `data/`.
- It uses no database unless you add one later (its own, `kl_` tables).
- It sets no cookies. Its service worker and browser storage belong to `live.chandyhack.com` only, which is a separate browser origin.
- Nothing in it reads or writes another site's files or databases.

---

## Part 1 — Create the subdomain (YOU, cPanel, about 5 minutes)

1. Log in to GoDaddy → **My Products** → your cPanel hosting → **cPanel Admin**.
2. In cPanel, open **Domains** (newer cPanel). Older cPanel has **Subdomains** instead.
3. Press **Create A New Domain**:
   - **Domain:** `live.chandyhack.com`
   - **Untick "Share document root"** (important: this gives it its own folder).
   - **Document root:** cPanel suggests `live.chandyhack.com` in your home folder. Keep that, so the path is `/home/<your-user>/live.chandyhack.com`, **not** inside `public_html`.
   - Press **Submit**.

   With the older **Subdomains** page: Subdomain `live`, Domain `chandyhack.com`, Document root `live.chandyhack.com` → **Create**.
4. DNS: when chandyhack.com's DNS is managed by GoDaddy for this hosting, cPanel creates the DNS record itself. If your DNS is somewhere else (e.g. Cloudflare), add an **A record** `live` pointing to the hosting's IP. cPanel shows the IP on the right under **General Information → Shared IP Address**.

**Check:** after 5–30 minutes, open `http://live.chandyhack.com/` on your phone. A blank page, "Index of /" or a cPanel default page are all fine at this stage. "Site can't be reached" means DNS is not ready: wait, or check step 4.

## Part 2 — HTTPS (YOU, cPanel, 5–60 minutes)

The microphone only works over HTTPS, and Khmer Live refuses to run without it.

1. cPanel → **SSL/TLS Status**.
2. Tick `live.chandyhack.com` (and `www.live.chandyhack.com` if it is listed) → **Run AutoSSL**.
3. Wait until the line shows a green padlock / "AutoSSL Domain Validated". This can take up to an hour.

**If SSL/TLS Status says AutoSSL is not available on your plan, stop here and tell me. Do not buy a certificate.** Some GoDaddy plans include a free certificate only for the main domain. We would then decide together, and nothing is bought without your approval.

**Check:** `https://live.chandyhack.com/` opens with a padlock and no warning.

## Part 3 — API keys (YOU, about 30 minutes in total)

Checked against the providers' official pages on **4 December 2026** (links below). Providers change these often, so re-check if months pass.

| | Groq | Google Gemini | Microsoft Azure Speech |
|---|---|---|---|
| What Khmer Live uses it for | Recognising **foreign** speech (Whisper), backup translation | Translation (best Khmer of the free options) | **Recognising spoken Khmer** and the **natural Khmer voice** (Sreymom, Piseth) |
| Free amount (official) | Per Whisper model: 20 requests/min, 2,000/day, 28,800 audio-seconds/day (8 h). Each request counts at least 10 s. `gpt-oss-120b`: 1,000 requests/day | Free tier: **no fixed numbers published any more.** Your own limits are shown at aistudio.google.com/rate-limit | **F0:** 5 hours of recognition and 0.5 million voice characters (about 9 hours of speech) per month. Only **1 recognition at a time**, **20 voice requests per 60 s** |
| Card needed? | No (free plan) | No, as long as you do **not** "set up billing" | **Yes**, to open an Azure account (identity check). The F0 resource itself cannot charge |
| Way you could be charged | Only if you upgrade to the Developer plan | Only if you link a billing account (that moves the project to Tier 1) | Only if you create **non-free** resources. See the 30-day rule below |
| Data | — | **Free-tier input may be used by Google to improve products, and humans may read it.** Never use it for confidential meetings (Khmer Live already refuses unless you approve a provider) | — |
| Official pages | console.groq.com/docs/rate-limits · /docs/speech-to-text | ai.google.dev/gemini-api/docs/rate-limits · /pricing · /terms · /available-regions (Cambodia is listed) | azure.microsoft.com/pricing/details/cognitive-services/speech-services · learn.microsoft.com/azure/ai-services/speech-service/language-support · speech-services-quotas-and-limits |

Two terms to be aware of (your decision, not a technical blocker):
- **Gemini:** Google's terms describe the API as "for professional or business purposes, not for consumer use", and require users to be 18+.
- **Azure free account:** the $200 credit lasts 30 days. Microsoft's page says the subscription is **disabled after 30 days unless you upgrade it to pay-as-you-go**. After upgrading, free resources such as Speech **F0 stay free**; you pay only for paid resources, and Khmer Live creates none. To protect yourself, add a **budget alert** (Cost Management → Budgets → $1, e-mail alert). If you prefer, skip Azure for now: you will get subtitles and the phone's own voice, but no Khmer speech recognition.

### 3a. Groq (5 minutes)
1. Open **console.groq.com**, sign in with Google or e-mail.
2. Left menu **API Keys** → **Create API Key** → name it `khmer-live` → **Submit**.
3. Copy the key (it starts with `gsk_`). It is shown **once**: paste it into a private note on your PC for now.
4. Do **not** open Billing / upgrade.

### 3b. Google Gemini (5 minutes)
1. Open **aistudio.google.com** with your Google account (18+).
2. **Get API key** → **Create API key** → "Create API key in new project". A separate project keeps it apart from anything else.
3. Copy the key (it starts with `AIza`).
4. Open **aistudio.google.com/rate-limit**. Note the free-tier requests per minute and per day shown for **Gemini 3.5 Flash-Lite**. They go into `config.php` (step 5c).
5. Do **not** press "Set up billing".

### 3c. Azure Speech F0 (15 minutes)
1. **portal.azure.com** → create a free account (it asks for a phone number and a card for identity).
2. Search **Speech** → choose **Speech service** (Azure AI Speech) → **Create**.
3. Settings:
   - **Subscription:** your free subscription.
   - **Resource group:** new → `khmer-live`.
   - **Region:** **Southeast Asia** (Singapore, closest to Cambodia).
   - **Name:** e.g. `khmer-live-speech`.
   - **Pricing tier: Free F0.** If F0 is not offered, you already have an F0 Speech resource in this subscription; use that one instead.
4. **Review + create** → **Create**.
5. Open the resource → **Keys and Endpoint** → copy **KEY 1** and **Location/Region** (`southeastasia`).
6. Optional but recommended: **Cost Management → Budgets → Add**, $1 per month, e-mail alert.

**Check:** you have three keys in a private note, plus the Gemini limits. **Never send keys by chat, e-mail or WhatsApp, and never put them in the app.** They go only into `config.php` on the server (Part 5).

## Part 4 — Upload the package (YOU, after you approve the deployment)

1. On your PC, download **`khmer-live/release/khmer-live-cpanel.zip`** from the GitHub branch `claude/khmer-live-translator-gp30lf`.
2. cPanel → **File Manager** → open the folder **`live.chandyhack.com`** (the subdomain's own folder; **not** `public_html`).
3. **Upload** → choose the ZIP → wait for 100% → back.
4. Right-click the ZIP → **Extract** → into `/live.chandyhack.com`. It creates a folder **`khmerlive`**.
5. Open `khmerlive`, **select all** → **Move** → to `/live.chandyhack.com` (one level up). Delete the now-empty `khmerlive` folder and the ZIP.
6. You should now see `index.html`, `api/`, `data/`, `download/`, `updates/`, `.htaccess` directly in `live.chandyhack.com`. Tick **Settings → Show Hidden Files** to see `.htaccess`.

**Check:** `https://live.chandyhack.com/` shows the Khmer Live welcome screen.

## Part 5 — Put the keys on the server (YOU, cPanel File Manager, 10 minutes)

1. In `live.chandyhack.com`: right-click **`config.sample.php` → Copy** → new name **`config.php`** (same folder).
2. Right-click `config.php` → **Edit**.
3. Make these changes (the file explains every line):

   **a. Access code for your father** (and one for you): invent codes of 9+ characters.
   ```php
   'access_codes' => [ '482-917-305' => 'Papa', '615-204-889' => 'Owner' ],
   ```
   **b. Groq**: in the `'whisper' => [` section, remove the `//` at the start of the two example blocks and paste your `gsk_…` key in both (`'api_key' => 'gsk_…'`).

   **c. Gemini and Groq translation**: in `'llm' => [`, remove the `//` of the **Gemini** block and the **Groq** block. Paste the keys. In the Gemini block, replace the example `'rpm' => 15, 'rpd' => 500` with the numbers from step 3b.4.

   **d. Azure**:
   ```php
   'azure' => [
       'key'    => 'KEY 1 from the portal',
       'region' => 'southeastasia',
       'plan'   => 'F0',
       'voice'       => true,
       'recognition' => true,
   ```
   **e. Leave `'spending_mode' => 'free'`** exactly as it is: paid services are then never used.
4. **Save Changes**.

`config.php` can never be downloaded: `.htaccess` blocks it, and PHP never shows its own source.

**Check:**
- **The two security URLs:** `https://live.chandyhack.com/config.php` must show a blank page or "Forbidden" (never your keys), and `https://live.chandyhack.com/data/` must show "Forbidden".
- **`https://live.chandyhack.com/api/check.php`:** type your access code → **Run the check**. Every line should be green. It makes one tiny real call to each service and shows a real French → Khmer translation. Copy the page (or a screenshot) for me if anything is red.

## Part 6 — The Android app for your father

**Signing: decide this once, before your father uses the app every day.** The APK in the repository is signed with a temporary *debug* key from my build machine. That machine is deleted after the session, so a later update signed with a different key **cannot install over it**. Android would ask to uninstall first, which deletes the documents saved on the phone.

- **For your own testing now:** the debug APK (`release/khmer-live-android-debug.apk`, 3.3.0) is fine. Do not install it on your father's phone: see `ANDROID_RELEASE.md` §0.
- **For your father's everyday phone:** create your own release key once (`ANDROID_RELEASE.md` §1: one `keytool` command on your Windows PC; Java needed). Then build the APK on GitHub (`ANDROID_RELEASE.md` §3, **Actions → Run workflow**; the key goes into GitHub *Secrets*, never into the repository). All future updates use the same key.

**Publish the APK and the download page:**
1. cPanel File Manager → `live.chandyhack.com/updates/` → **Upload** the APK, renamed to e.g. `khmer-live-3.3.0.apk`.
2. In `updates/`, copy `android.json.sample` to **`android.json`** and edit it. Use the values from GitHub's `SHA256SUMS.txt`, or from the table in my reply for the debug build:
   - `versionCode`, `versionName`
   - `apkUrl` (just the file name)
   - `sha256`, `size`, `certSha256`, `published`
3. Open **`https://live.chandyhack.com/download/`** on the phone. It shows the version, checks on the server that the file matches the SHA-256, and gives the **Download** button plus Khmer install steps. If the file does not match, it shows "do not install" and no button.

**What your father does (3.3):** open the download page → Download → Install (allow "unknown apps" once) → open Khmer Live → the short guided setup: language **ខ្មែរ**, **Simple mode** (recommended), Khmer voice (press «ស្តាប់» to hear it), allow the microphone and test it, put on his headphones and listen again → done. Then (best done by you, once) Settings → type his access code → Connect. From then on he sees only the orb, the Start button and three large tiles; «មុខងារច្រើនទៀត» opens everything else. The APK already points at `https://live.chandyhack.com/`; there are **no API keys on the phone** and nothing else to set. In the Android app, media translation starts in **Khmer priority** mode (the original is lowered while the Khmer voice speaks).

## Part 7 — First real tests and diagnostics

On the phone: **Profile → Diagnostics → Run the check**. It tests, with real calls:
- the server and the sign-in;
- whether spoken Khmer can be recognised (Azure) and whether the natural Khmer voice is available;
- real **English, Chinese and French → Khmer** and **Khmer → English** translations, with the time each took.

After a few minutes of real translation, open Diagnostics again: **Live translation speed** shows the real median times (recognition, translation, voice, total to the first Khmer sound) and the voice-queue delay. These are the first real speed measurements; send them with the report.

Then press **Read a Khmer sentence** (answer "did you hear it?") and **Say one sentence** (the microphone and recognition). Press **Copy report** and paste it to me. The report contains no codes or keys.

Then work through `REAL_WORLD_TEST_PLAN.md` and fill in its results table. That is what turns "compiled" into "tested".
