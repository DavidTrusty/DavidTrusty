<?php
/**
 * Khmer Live — server configuration.
 *
 * 1. Copy this file to "config.php" (same folder).
 * 2. Fill in your access code and the API keys you have (see API_SETUP.md for where to get them).
 * 3. Open  https://your-site/khmerlive/api/check.php  to test every key.
 *
 * API keys stay in this file on the server. They are never sent to the phone.
 * This file cannot be downloaded: it is PHP (the server runs it, it does not show it) and the
 * included .htaccess also blocks it.
 *
 * Provider entries below are EXAMPLES, commented out. Model names and free limits were collected
 * on 2 December 2026 from public sources and change often: confirm each model name in the
 * provider's own console before use. The 'limits' are only this server's estimate — when a provider
 * refuses a request, the server notices and moves on regardless of what is written here.
 */
return [

    // ---- Who may use the app -------------------------------------------------------------------
    // One code per person: 'code' => 'name'. Use at least 9 random digits/letters.
    'access_codes' => [
        // '743-218-906' => 'Papa',
    ],
    'token_days'    => 180,      // how long a phone stays signed in after entering its code
    'require_https' => true,

    // ---- Spending -------------------------------------------------------------------------------
    // The MOST any phone may use. The app's own setting can only choose this or lower.
    //   'free'      = never use a provider marked 'tier' => 'paid', never use Azure on a paid plan.
    //                 When the free allowances are used up the app stops and says so, in Khmer.
    //   'automatic' = free first; paid providers only within the budget below.
    //   'premium'   = fastest/most accurate (paid) first, within the budget below.
    // Changing this line is the ONLY way a paid service is ever used.
    'spending_mode' => 'free',
    'budget' => ['daily_usd' => 1.00, 'monthly_usd' => 10.00],   // paid usage only; 0 = no cap
    'daily_minutes' => 0,        // optional cap on listening time per day (0 = none)

    // Verified on 4 Dec 2026 against official pages (re-check them, providers change limits):
    //  - Groq free plan, per model (console.groq.com/docs/rate-limits): whisper-large-v3 and -turbo
    //    20 req/min, 2,000 req/day, 7,200 audio s/hour, 28,800 audio s/day; every request counts at
    //    least 10 s (console.groq.com/docs/speech-to-text). openai/gpt-oss-120b: 30/min, 1,000/day,
    //    200K tokens/day. No card on the free plan.
    //  - Gemini free tier (ai.google.dev/gemini-api/docs/rate-limits): limits are NOT published per
    //    model any more; your project's numbers are on aistudio.google.com/rate-limit. Copy them into
    //    'limits' below. The free tier's input may be used to improve Google products, with human review.
    //  - Azure Speech F0 (azure.microsoft.com pricing + learn.microsoft.com quotas): 5 audio hours of
    //    real-time recognition and 0.5 million voice characters a month; 1 recognition at a time;
    //    20 voice requests per 60 seconds. km-KH recognition and voices Sreymom / Piseth are listed.

    // ---- Speech recognition: free recording-based services (OpenAI-compatible /audio/transcriptions)
    // Tried in order; when one's allowance is spent the next is used.
    // 'confidential_ok' => true ONLY for services you have approved for confidential meetings.
    'whisper' => [
        // [
        //     'name' => 'groq-whisper-turbo', 'tier' => 'free',
        //     'base_url' => 'https://api.groq.com/openai/v1', 'api_key' => 'gsk_...',
        //     'model' => 'whisper-large-v3-turbo',
        //     'limits' => ['rpm' => 20, 'rpd' => 2000, 'audio_seconds_per_day' => 28800],
        //     'min_billed_seconds' => 10, 'reset_tz' => 'UTC', 'confidential_ok' => false,
        // ],
        // [   // same key, second model: Groq counts its limits per model
        //     'name' => 'groq-whisper-v3', 'tier' => 'free',
        //     'base_url' => 'https://api.groq.com/openai/v1', 'api_key' => 'gsk_...',
        //     'model' => 'whisper-large-v3',
        //     'limits' => ['rpm' => 20, 'rpd' => 2000, 'audio_seconds_per_day' => 28800],
        //     'min_billed_seconds' => 10, 'reset_tz' => 'UTC', 'confidential_ok' => false,
        // ],
    ],

    // ---- Translation: OpenAI-compatible chat services, tried in order ------------------------------
    // Put the service with the best Khmer first. 'limits': rpm = requests/minute, rpd = requests/day.
    // 'vision' => true  marks a model that can read images (camera / photo / screenshot translation,
    //                   api/vision.php). Set it ONLY for a model the provider's own documentation
    //                   lists as image-capable; without any such entry the camera tool says so and
    //                   sends nothing. Example: add  'vision' => true,  to an entry below once you
    //                   have confirmed its model accepts images.
    'llm' => [
        // [   // Google Gemini (AI Studio key). Best Khmer of the free options; small daily allowance.
        //     // Its free tier may use your text to improve Google products: never mark it confidential_ok.
        //     'name' => 'gemini-flash-lite', 'tier' => 'free',
        //     'base_url' => 'https://generativelanguage.googleapis.com/v1beta/openai', 'api_key' => '...',
        //     'model' => 'gemini-3.5-flash-lite',
        //     // EXAMPLE limits: replace with the numbers AI Studio shows for your project (rate-limit page)
        //     'limits' => ['rpm' => 15, 'rpd' => 500], 'reset_tz' => 'America/Los_Angeles', 'confidential_ok' => false,
        // ],
        // [   // Groq
        //     'name' => 'groq-gpt-oss', 'tier' => 'free',
        //     'base_url' => 'https://api.groq.com/openai/v1', 'api_key' => 'gsk_...',
        //     'model' => 'openai/gpt-oss-120b',
        //     'limits' => ['rpm' => 30, 'rpd' => 1000, 'tokens_per_day' => 200000], 'reset_tz' => 'UTC', 'confidential_ok' => false,
        // ],
        // [   // SEA-LION (AI Singapore): tuned for Southeast Asian languages, no published daily cap
        //     'name' => 'sea-lion', 'tier' => 'free',
        //     'base_url' => 'https://api.sea-lion.ai/v1', 'api_key' => '...',
        //     'model' => 'aisingapore/Qwen-SEA-LION-v4.5-27B-IT',
        //     'limits' => ['rpm' => 10], 'confidential_ok' => false,
        // ],
        // [   // Cloudflare Workers AI: put your account id in the URL. 10,000 "neurons" a day.
        //     'name' => 'cloudflare-gemma', 'tier' => 'free',
        //     'base_url' => 'https://api.cloudflare.com/client/v4/accounts/YOUR_ACCOUNT_ID/ai/v1', 'api_key' => '...',
        //     'model' => '@cf/google/gemma-4-26b-a4b-it',
        //     'limits' => ['rpd' => 3000], 'reset_tz' => 'UTC', 'confidential_ok' => false,
        // ],
        // [   // OpenRouter free models: only 50 requests a day unless you once bought $10 of credit
        //     'name' => 'openrouter-free', 'tier' => 'free',
        //     'base_url' => 'https://openrouter.ai/api/v1', 'api_key' => 'sk-or-...',
        //     'model' => 'google/gemma-4-31b-it:free',
        //     'limits' => ['rpm' => 20, 'rpd' => 50], 'reset_tz' => 'UTC', 'confidential_ok' => false,
        // ],
        // [   // Example of a PAID provider. Ignored unless 'spending_mode' is 'automatic' or 'premium'.
        //     'name' => 'paid-model', 'tier' => 'paid',
        //     'base_url' => 'https://.../v1', 'api_key' => '...', 'model' => '...',
        //     'price_in' => 0.10, 'price_out' => 0.50,   // USD per million tokens, from the provider's price page
        //     'confidential_ok' => false,
        // ],
    ],

    // ---- Azure AI Speech (optional): the natural Khmer voices, and live streaming recognition -------
    // 'plan' => 'F0'  free tier: 0.5 million voice characters and 5 recognition hours per month,
    //                 Azure stops by itself at the limit and never bills.
    // 'plan' => 'S0'  paid: only ever used when 'spending_mode' is 'automatic' or 'premium'.
    'azure' => [
        'key'    => '',
        'region' => 'southeastasia',
        'plan'   => 'F0',
        'voice'       => true,    // use Azure for the Khmer voice (Sreymom / Piseth)
        'recognition' => true,    // 3.1: needed to recognise SPOKEN KHMER (two-way conversation,
                                  // Khmer -> foreign). In FREE mode Azure recognition is used only
                                  // for conversations (or when no Whisper service is left); TV and
                                  // meetings use the free Whisper services first. F0 = 5 h a month.
        'confidential_ok' => false,
        'voice_female' => 'km-KH-SreymomNeural',
        'voice_male'   => 'km-KH-PisethNeural',
        // list prices, used only to estimate cost on the paid plan: check Azure's price page
        'stt_per_hour_usd' => 1.00, 'tts_per_million_chars_usd' => 15.00,
    ],

    // ---- 4.2: more Azure Speech resources (optional) --------------------------------------------------
    // The 'azure' block above is resource number one ("primary"). Add more here; they can be added, disabled or
    // removed at any time without a new app. Read docs/AZURE_RESOURCES_4.2.md first. In short:
    //  * Only resources Microsoft lets you hold. The free account is one per customer; do NOT open more accounts
    //    to get more free characters — that breaks Microsoft's terms and this app's rules.
    //  * KEY 1 and KEY 2 of ONE resource share ONE allowance: list both only with the same 'quota_group'.
    //  * A resource on plan S0 is PAID: it is used only when 'spending_mode' allows it and within the budget.
    // Each entry inherits voices, allowances and list prices from the 'azure' block unless it sets them.
    'azure_resources' => [
        // [
        //     'name' => 'backup', 'key' => '', 'region' => 'eastasia', 'plan' => 'F0',
        //     'enabled' => true, 'priority' => 2, 'quota_group' => '',   // '' = its own allowance
        //     'voice' => true, 'recognition' => false,
        //     'free_tts_chars_per_month' => 500000, 'free_stt_seconds_per_month' => 18000,
        // ],
    ],

    // ---- 4.2: Gemini text-to-speech (optional, FREE tier only) ----------------------------------------
    // A second natural voice for the Standard engine when Azure's allowance is used up. Live media only by
    // default (on the free tier Google may use the text to improve its products); never confidential sessions.
    // Model names and the endpoint were read on Google's speech-generation guide on 18 Dec 2026; this server
    // never ran them against Google. Google does not publish the free-tier limits: copy your project's numbers
    // from aistudio.google.com/rate-limit into 'limits' (0 = unknown; the server then waits whenever Google says).
    'gemini_tts' => [
        'enabled' => false,
        'api_key' => '',              // '' = reuse the Gemini Live key below AND its billing_disabled confirmation
        'billing_disabled' => false,  // true ONLY after checking that this key's Google project has no billing account
        'models' => ['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts'],
        'voices' => ['Kore', 'Charon', 'Aoede', 'Puck', 'Leda', 'Orus', 'Fenrir', 'Zephyr'],
        'voice_female' => '',         // chosen by listening (Settings → Voice → Compare voices); Google gives no gender
        'voice_male' => '',
        'limits' => ['rpm' => 0, 'rpd' => 0],
        'kinds' => ['tv'],            // session kinds that may use it: 'tv' = Live media
        'daily_chars_cap' => 0,       // this server's own safety cap per day (0 = none)
    ],

    // ---- Gemini Live Translate (3.5, EXPERIMENTAL): direct speech-to-speech, Google's own Khmer voice ------
    // Sound goes from the phone / browser straight to Google with a 30-minute token made here; this key
    // never leaves the server. Used ONLY for public media (Live media translation), never for meetings,
    // conversations or confidential sessions: on the free tier Google may use the content to improve its
    // products. Read docs/GEMINI_LIVE_SETUP.md first.
    //   1. Create a NEW project and key at https://aistudio.google.com/apikey and do NOT link a billing
    //      account to that project ("Free tier" must be shown for it in AI Studio).
    //   2. Paste the key, set 'enabled' => true, and set 'billing_disabled' => true ONLY after you have
    //      checked step 1 yourself: this server cannot see Google's billing state. With billing linked,
    //      Google charges this model per minute.
    // Model name and limits were read on 4 Dec 2026 (free tier: 20,000 tokens a minute, no daily limit
    // published; 25 tokens per second of sound). Never run against the real service by the developers.
    'gemini_live' => [
        'enabled' => false,
        'api_key' => '',
        'billing_disabled' => false,
        'model' => 'gemini-4-live-translate',
        'voice' => 'Kore',           // preset voice (the one name Google's guide shows). '' = imitate each speaker
        'voices' => [],              // other preset names to offer in the app, e.g. ['Kore', '...'] from Google's voice list
        // 3.6 voice matching. "Automatic" and "Original voice style" ask Google for NO preset voice: the model then
        // imitates each speaker (Google's guide, read 7 Dec 2026). "Male voice" / "Female voice" need a preset each;
        // Google's list has no male/female labels, so listen in AI Studio first and put the names here.
        'voice_male' => '',          // '' = "Male voice" uses 'voice' above and the app says so
        'voice_female' => '',        // '' = "Female voice" uses 'voice' above and the app says so
        'voice_matching' => true,    // false = never use voice replication
        'daily_minutes_cap' => 120,  // this server's own safety cap per day, all devices together (0 = none)
    ],

    // Allow the phone's own Khmer voice (free, unlimited) when Azure's voice is not available.
    // Most Android phones have one; iPhones and iPads do not.
    'device_voice' => true,

    // ---- Translation behaviour -------------------------------------------------------------------
    // Fixed terminology, one "source = Khmer" per line. Example:  "Élysée = វិមានអេលីហ្សេ"
    'glossary'      => '',
    'spell_numbers' => true,   // the voice reads digits as Khmer number words

    // 3.1: the AI assistant is a LANGUAGE assistant only. The archived 3.0 modes (questions about saved
    // meetings, general questions) stay switched off; true re-enables them for api/assistant.php.
    'legacy_assistant' => false,

    // ---- OPTIONAL database (3.0): accounts, devices and encrypted sync between devices ----------
    // Leave 'dsn' empty and the app works exactly as without it (access codes, translation, documents
    // on the phone). To turn it on, follow docs/DATABASE.md: create a NEW, DEDICATED database and user
    // in cPanel (never the database of another application), paste them here, then open install.php.
    //   'dsn' => 'mysql:host=localhost;dbname=cpaneluser_khmerlive;charset=utf8mb4'
    'database' => [
        'dsn'      => '',
        'user'     => '',          // e.g. 'cpaneluser_klapp'
        'password' => '',
        'prefix'   => 'kl_',       // every table starts with this; nothing else is touched
    ],
    // Protects install.php. Put a long random value here only while installing, then empty it again.
    'install_key' => '',
    // Sync stores only encrypted data the server cannot read. quota_mb is per person (access code).
    'sync' => ['enabled' => true, 'quota_mb' => 200, 'max_item_kb' => 2048, 'rate_per_minute' => 120],
];
