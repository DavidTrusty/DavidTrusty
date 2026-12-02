<?php
/**
 * Khmer Live — server configuration.
 *
 * 1. Copy this file to "config.php" (same folder).
 * 2. Fill in your access code(s) and API keys below.
 * 3. Open  https://your-site/khmerlive/api/health.php  to check the installation.
 *
 * API keys stay in this file on the server. They are never sent to the phone.
 * This file cannot be downloaded: it is PHP (the server runs it, it does not show it) and the
 * included .htaccess also blocks it.
 */
return [

    // ---- Who may use the app -------------------------------------------------------------------
    // One code per person: 'code' => 'name'. Use at least 9 random digits/letters.
    'access_codes' => [
        // '743-218-906' => 'Papa',
    ],
    'token_days'    => 180,      // how long a phone stays signed in after entering its code
    'require_https' => true,     // keep true on the internet

    // ---- Engines ---------------------------------------------------------------------------------
    // stt (speech recognition):  'azure'   = live streaming, automatic language detection, lowest delay
    //                            'whisper' = any OpenAI-compatible /audio/transcriptions endpoint
    //                                        (e.g. a free tier). Sends short recordings: simpler and
    //                                        can be free, but the Khmer voice is several seconds later.
    //                            'demo'    = SIMULATED, nothing is really recognised
    // tts (Khmer voice):         'azure'   = Khmer neural voices Sreymom (female) and Piseth (male)
    //                            'none'    = subtitles only
    //                            'demo'    = SIMULATED hum
    'stt' => 'demo',
    'tts' => 'demo',

    // Azure AI Speech (portal.azure.com -> create a "Speech" resource -> Keys and Endpoint).
    'azure' => [
        'key'          => '',
        'region'       => 'southeastasia',
        'voice_female' => 'km-KH-SreymomNeural',
        'voice_male'   => 'km-KH-PisethNeural',
    ],

    // Translation: one or more OpenAI-compatible chat-completions services, tried in order.
    // If the first one fails or is rate-limited (common on free tiers) the next one is used.
    // Copy base_url and model from the provider's own documentation.
    // Leave the list empty for SIMULATED translation.
    'llm' => [
        // ['name' => 'my-provider', 'base_url' => 'https://.../v1', 'api_key' => '...', 'model' => '...'],
    ],

    // Only used when 'stt' => 'whisper'.
    'whisper' => [
        'base_url' => '',
        'api_key'  => '',
        'model'    => '',
    ],

    // ---- Translation behaviour -------------------------------------------------------------------
    // Fixed terminology, one "source = Khmer" per line. Example:  "Élysée = វិមានអេលីហ្សេ"
    'glossary'      => '',
    'spell_numbers' => true,   // the voice reads digits as Khmer number words

    // ---- Spending limits ---------------------------------------------------------------------------
    // When a limit is reached the server stops issuing speech tokens and translations until the
    // next day/month. 0 = no limit. On Azure's free "F0" tier Azure itself also stops at the free quota.
    'limits' => [
        'daily_usd'     => 2.00,
        'monthly_usd'   => 20.00,
        'daily_minutes' => 0,      // e.g. 180 = at most 3 hours of listening per day
    ],
    // List prices used for the estimate. Check your providers' price pages and adjust (0 for free tiers).
    'prices' => [
        'stt_per_hour_usd'          => 1.00,
        'tts_per_million_chars_usd' => 15.00,
        'llm_input_per_mtok_usd'    => 0.10,
        'llm_output_per_mtok_usd'   => 0.50,
    ],
];
