<?php
/**
 * Gemini Live Translate (3.5, EXPERIMENTAL): direct speech-to-speech translation.
 *
 * The phone or browser streams sound straight to Google with a short-lived token minted here; the
 * permanent key never leaves this server. Rules enforced in this file:
 *  - OFF unless the owner enabled it AND confirmed that the key's Google project has NO billing account
 *    ('billing_disabled' => true). This server cannot see Google's billing state, so it never assumes it.
 *  - Public media only: refused for meetings, conversations and every confidential session (the free tier's
 *    content may be used by Google to improve its products).
 *  - Free only: when Google refuses for quota, or this server's own daily safety cap is reached, the answer
 *    is "free allowance used up" and the app continues with the Standard engine. Nothing paid is selected.
 *
 * Endpoint, fields and model name follow Google's pages read on 4 Dec 2026 (live-translate, ephemeral-tokens,
 * api-reference/live). NOTHING here was run against the real service in the build environment.
 */
declare(strict_types=1);

const KL_LIVE_DEFAULTS = [
    'enabled' => false,
    'api_key' => '',
    'billing_disabled' => false,
    'model' => 'gemini-4-live-translate',
    'voice' => 'Kore',          // a preset voice: consistent for the whole session. '' = Google imitates each speaker
    'voices' => [],             // more preset names the app may offer (from Google's voice list); 'voice' is always offered
    // 3.6 voice matching. Google's guide (read 7 Dec 2026): with NO preset voice the model "uses instant voice
    // replication to mirror each speaker's tone, pacing, and pitch"; with a preset, that voice is used "for every
    // speaker in the session" and cannot change mid-stream. Google's preset list has no male/female labels, so the
    // two names below are EMPTY until the owner has listened and chosen (AI Studio → voice library).
    'voice_male' => '',         // preset used when the app asks for "Male voice"; '' = fall back to 'voice' and say so
    'voice_female' => '',       // preset used when the app asks for "Female voice"; '' = fall back to 'voice' and say so
    'voice_matching' => true,   // false = never ask for voice replication: "Automatic" / "Original" then use 'voice'
    'target' => 'km',
    'daily_minutes_cap' => 120, // THIS SERVER'S safety cap per day (all phones together); 0 = none. Not a Google limit.
    'token_minutes' => 30,
    'token_url' => 'https://generativelanguage.googleapis.com/v1beta/auth_tokens',
    // Tried in order by the app. The reference says tokens are used with "BidiGenerateContentConstrained";
    // the first URL is that method on the documented path (derived, never tested), the second is the path the
    // translate guide itself shows.
    'ws_urls' => [
        'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained',
        'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent',
    ],
    'session_resumption' => true, // not documented for this model: the app drops it by itself if Google rejects it
    'confidential_ok' => false,   // has no effect: this engine is never used for confidential sessions
];

function kl_live_cfg(array $cfg): array {
    $l = is_array($cfg['gemini_live'] ?? null) ? $cfg['gemini_live'] : [];
    return array_merge(KL_LIVE_DEFAULTS, $l);
}

/** Seconds streamed today, as the phones reported them (this server's estimate). */
function kl_live_used(array &$d): float { kl_day_state($d); return (float) ($d['days'][gmdate('Y-m-d')]['geminiSeconds'] ?? 0); }

/**
 * Can this session use the engine? ['available' => bool, 'reason' => code, ...public facts].
 * Reasons: off | no_key | billing_unconfirmed | media_only | confidential | daily_cap | cooling
 */
function kl_live_status(array $cfg, string $kind, bool $confidential): array {
    $l = kl_live_cfg($cfg);
    $voices = array_values(array_unique(array_filter(array_map('strval', array_merge([$l['voice']], is_array($l['voices']) ? $l['voices'] : [])), fn($v) => preg_match('/^[A-Za-z0-9 _-]{1,40}$/', $v) === 1)));
    $pub = ['model' => (string) $l['model'], 'voice' => (string) $l['voice'], 'voices' => $voices, 'capMinutes' => (int) $l['daily_minutes_cap'], 'usedMinutes' => 0.0, 'usageSource' => 'estimated', 'resetAt' => 0];
    $no = fn(string $why) => ['available' => false, 'reason' => $why] + $pub;
    if (empty($l['enabled'])) return $no('off');
    if ((string) $l['api_key'] === '') return $no('no_key');
    if ($l['billing_disabled'] !== true) return $no('billing_unconfirmed');
    if ($confidential) return $no('confidential');
    if ($kind !== 'tv') return $no('media_only');
    [$used, $cool] = kl_store('router', fn(array &$d) => [kl_live_used($d), (int) ($d['geminiLive']['coolUntil'] ?? 0)]);
    $pub['usedMinutes'] = round($used / 60, 1);
    if ($cool > time()) return ['available' => false, 'reason' => 'cooling', 'resetAt' => $cool] + $pub;
    if ($l['daily_minutes_cap'] > 0 && $used / 60 >= $l['daily_minutes_cap']) return ['available' => false, 'reason' => 'daily_cap', 'resetAt' => kl_next_day('UTC')] + $pub;
    return ['available' => true, 'reason' => ''] + $pub;
}

/**
 * 3.6: the voice for a voice-matching choice. → [preset name ('' = replication), mode, gender known?, note]
 * 'auto' / 'original' → no preset (Google imitates each speaker) unless the owner switched matching off.
 * 'male' / 'female' → the owner's preset for it; when none is set, the ordinary preset, and the app is told.
 * '' (an app older than 3.6) → the ordinary preset, exactly as before.
 */
function kl_live_voice(array $l, string $match, string $asked): array {
    $ok = fn($v) => is_string($v) && preg_match('/^[A-Za-z0-9 _-]{1,40}$/', $v) === 1;
    $base = $asked !== '' ? $asked : (string) $l['voice'];
    if ($match === 'auto' || $match === 'original') {
        if (!empty($l['voice_matching'])) return ['', 'replicate', '', ''];
        return [$base, $base === '' ? 'replicate' : 'preset', '', 'voice matching is switched off on the server'];
    }
    if ($match === 'male' || $match === 'female') {
        $v = $l['voice_' . $match] ?? '';
        if ($ok($v)) return [(string) $v, 'preset', $match, ''];
        return [$base, $base === '' ? 'replicate' : 'preset', '', "no $match preset voice is set on the server: the ordinary preset voice is used"];
    }
    return [$base, $base === '' ? 'replicate' : 'preset', '', ''];
}

/** The setup the token is locked to; the app sends exactly this as its first message. */
function kl_live_setup(array $l, string $voice, string $handle): array {
    $gen = ['responseModalities' => ['AUDIO'], 'translationConfig' => ['targetLanguageCode' => (string) $l['target']]];
    if ($voice !== '') $gen['speechConfig'] = ['voiceConfig' => ['prebuiltVoiceConfig' => ['voiceName' => $voice]]];
    $setup = [
        'model' => 'models/' . $l['model'],
        'inputAudioTranscription' => new stdClass(),
        'outputAudioTranscription' => new stdClass(),
        'generationConfig' => $gen,
    ];
    if (!empty($l['session_resumption'])) $setup['sessionResumption'] = $handle !== '' ? ['handle' => $handle] : new stdClass();
    return $setup;
}
