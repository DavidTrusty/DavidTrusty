# Azure voice resources and Gemini voice: owner's configuration guide (4.2)

Everything below is done **once, by the owner, in `config.php` on the server**. No APK rebuild is needed and the phone never sees a key. Your father never has to touch any of it.

> Read first. Microsoft gives **one free account per customer** (azure.microsoft.com/free). Do **not** create extra Microsoft accounts, subscriptions or e-mail addresses to get more free voice. That breaks Microsoft's terms and this project's rule 11, and the server is deliberately not built to do it. Extra resources are only for legitimate cases: a backup region, a resource you already have, or a paid resource you have approved.

## 1. What you have today

Your existing `'azure' => [...]` section stays exactly as it is and becomes the **primary** resource (`az-primary`). Its usage this month is carried over.

## 2. Adding resources

In `config.php`, below `'azure'`, add `'azure_resources'` (see `config.sample.php` for a commented example):

```php
'azure_resources' => [
    [
        'name' => 'backup',          // shown on the dashboard; letters/digits
        'key' => '…',                // stays on the server, never shown anywhere
        'region' => 'eastasia',      // the resource's region, as shown in the Azure portal
        'plan' => 'F0',              // F0 = free; S0 = PAID (see section 4)
        'enabled' => true,           // false = keep the entry but never use it
        'priority' => 2,             // lower number = tried first; primary is 1
        'quota_group' => '',         // '' = its own allowance; same text = they share one allowance
        'voice' => true,             // used for the natural Khmer voice
        'recognition' => false,      // used for Khmer speech recognition
        'free_tts_chars_per_month' => 500000,
        'free_stt_seconds_per_month' => 18000,
    ],
],
```

- Up to 20 entries are read. Six is plenty.
- To remove a resource, delete the entry or set `'enabled' => false`. The change takes effect on the next request.

## 3. KEY 1 / KEY 2 and shared allowances

- Every Azure Speech resource shows **two keys**. They are two passwords for the **same** resource and share **one** allowance. Listing both gives no extra voice time; at most it gives a spare key.
- The server treats the same key listed twice as one allowance automatically.
- If you list KEY 1 and KEY 2 separately, give both entries the same `'quota_group' => 'main'` so they are counted once.
- Several resources in **one** subscription: Microsoft's documentation did not state (18 Dec 2026) whether each free F0 resource has its own allowance or they share one. If in doubt, give them the same `quota_group`. The dashboard then never shows more free time than really exists.
- **"Possibly shared" on the dashboard (`sharedSuspect`)** means that two resources the server counted separately were both refused by Microsoft for quota within 24 hours, although the server had counted less than half their allowance as used. Most likely they share one allowance: give them one `quota_group`.

## 4. Paid resources (S0): only with your approval

- An entry with `'plan' => 'S0'` is **never** used while `spending_mode` is `'free'` (the default). This is enforced on the server and covered by tests.
- It is used only if you change `spending_mode` to `'automatic'` or `'premium'`, and only within `budget` (`daily_usd` / `monthly_usd`).
- Check Microsoft's current price before deciding. `docs/VOICE_CAPACITY_4.2.md` §4 gives a rough monthly figure; the price there comes from an example on Microsoft's quotas page and was not confirmed on the price list.

## 5. How the server uses them

1. For each sentence of Live Media, the phone asks the server for a 10-minute voice token. The server tries the usable resources in priority order, at most 3 per request.
2. Each refusal is classified:
   - **auth** (401/403, wrong key): the resource rests for 1 hour and the dashboard shows "key refused";
   - **rate** (429, Microsoft's 20 requests a minute on F0): it rests for 60 seconds;
   - **quota**: that allowance is marked used up until the 1st of next month;
   - **error** or **outage**: it rests for 30 seconds.
3. The phone also reports refusals from Microsoft itself (`azureRefused`) and asks for a different resource next time (`avoid`).
4. When no free Azure allowance is left, the phone moves to the Gemini voice (if enabled), then to the phone's own voice. The same male/female choice is kept, Live Media is not restarted and no new consent is asked. The phone shows a one-line notice, and the switch is counted.
5. On the 1st of the month (Azure's reset) Azure is used again automatically.

## 6. Checking it

- **`/api/check.php`** (owner's check page): one row per resource, with name, region, plan and whether a token could be obtained. It shows no key.
- **AI Usage → Voice** in the app: per resource the characters used / allowance (the server's own count, labelled *estimate*), the state (ready, resting, used up until …, key refused, off, paid – not allowed), and *possibly shared*.

## 7. Gemini voice (optional, free tier only)

The second natural voice. Google lists Khmer for `gemini-3.8-flash-tts` and `gemini-3.8-flash-lite-tts` and calls the free tier "Free of charge". **These adapters have not been run against Google.**

1. The simplest option is to reuse the Gemini Live key. In `'gemini_tts'` leave `'api_key' => ''`; the server then reuses `gemini_live.api_key` **and its `billing_disabled` confirmation**. With its own key, you must also confirm `'billing_disabled' => true` yourself, only after checking that the key's Google project has no billing account.
2. Set `'enabled' => true`.
3. Open **aistudio.google.com/rate-limit** for that project and copy the numbers for the two TTS models into `'limits' => ['rpm' => …, 'rpd' => …]`. Google does not publish them; 0 means unknown, and the server then simply waits whenever Google says so.
4. Optionally set a safety cap per day, `'daily_chars_cap'`.
5. Choosing voices:
   - Google gives its 30 voices names, not genders. Open the app, go to **Settings → Voice → Compare voices**, listen to the Gemini voices, and pick a male and a female one. That choice is saved on the phone.
   - You can also set a default for every device: `'voice_female' => 'Kore'`, `'voice_male' => 'Charon'` (example names; choose by listening).
6. Privacy: on the free tier Google may use the text to improve its products. The Gemini voice is therefore used **only for Live Media** (`'kinds' => ['tv']`) and never in confidential sessions. Do not widen `kinds` unless you accept that.

## 8. What not to do

- Do not paste keys into the app, the APK, chat messages or screenshots.
- Do not create new accounts to get more free allowance.
- Do not enable billing on the Gemini project.
- Do not set an S0 resource and `spending_mode` other than `free` unless you have decided to pay.
