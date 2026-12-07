<?php
/**
 * POST {kind, confidential, voice?, match?, handle?, resumption?} -> {token, wsUrls, setup, model, voice, voiceMode, voiceGender, voiceNote, expiresIn}
 * Mints a single-use, short-lived Gemini Live token (3.5). The permanent key stays here. See _live.php.
 */
require __DIR__ . '/_lib.php';
require __DIR__ . '/_live.php';
[$cfg] = kl_begin('POST');
$b = kl_body(4096);
$ctx = kl_ctx($cfg, $b);
$kind = is_string($b['kind'] ?? null) ? $b['kind'] : 'tv';
$st = kl_live_status($cfg, $kind, $ctx['confidential']);
if (!$st['available']) {
    match ($st['reason']) {
        'confidential', 'media_only' => kl_refuse(['reason' => 'not_approved']),
        'daily_cap', 'cooling' => kl_refuse(['reason' => 'exhausted', 'resetAt' => $st['resetAt']]),
        default => kl_fail(503, 'provider_unavailable', 'Gemini Live is not set up on this server (' . $st['reason'] . ')'),
    };
}
if (!kl_rate('live', 30, 600)) kl_fail(429, 'too_many_requests');
$l = kl_live_cfg($cfg);
$voice = is_string($b['voice'] ?? null) && in_array($b['voice'], $st['voices'], true) ? $b['voice'] : (string) $l['voice'];
$match = is_string($b['match'] ?? null) && in_array($b['match'], ['auto', 'original', 'male', 'female'], true) ? $b['match'] : '';
[$voice, $voiceMode, $voiceGender, $voiceNote] = kl_live_voice($l, $match, is_string($b['voice'] ?? null) && in_array($b['voice'], $st['voices'], true) ? $b['voice'] : '');
$handle = is_string($b['handle'] ?? null) && preg_match('/^[\x21-\x7e]{1,4096}$/', $b['handle']) ? $b['handle'] : '';
if (($b['resumption'] ?? true) === false) $l['session_resumption'] = false;
$setup = kl_live_setup($l, $voice, $handle);
$minutes = max(5, min(60, (int) $l['token_minutes']));
$body = json_encode([
    'uses' => 1,
    'expireTime' => gmdate('Y-m-d\TH:i:s\Z', time() + $minutes * 60),
    'newSessionExpireTime' => gmdate('Y-m-d\TH:i:s\Z', time() + 120),
    'bidiGenerateContentSetup' => $setup,
]);
[$status, $out, $err] = kl_curl((string) $l['token_url'], ['x-goog-api-key: ' . $l['api_key'], 'Content-Type: application/json'], $body, 12);
$j = json_decode($out, true);
if ($status === 429 || (is_array($j) && ($j['error']['status'] ?? '') === 'RESOURCE_EXHAUSTED')) {
    // Google's own refusal: hold off for a while, never try anything paid
    $until = time() + 900;
    kl_store('router', function (array &$d) use ($until) { $d['geminiLive']['coolUntil'] = $until; });
    kl_refuse(['reason' => 'exhausted', 'resetAt' => $until]);
}
if ($status === 402) kl_refuse(['reason' => 'exhausted', 'resetAt' => 0]);
$token = is_array($j) && is_string($j['name'] ?? null) ? $j['name'] : '';
if ($status !== 200 || $token === '') {
    $why = is_array($j) ? (string) ($j['error']['status'] ?? '') : '';
    kl_fail(502, 'provider_unavailable', 'Google refused the token request (HTTP ' . $status . ($why !== '' ? ' ' . preg_replace('/[^A-Z_]/', '', $why) : '') . ') ' . $err);
}
kl_json([
    'token' => $token, 'wsUrls' => array_values(array_filter((array) $l['ws_urls'], fn($u) => is_string($u) && str_starts_with($u, 'wss://') || (is_string($u) && str_starts_with($u, 'ws://127.0.0.1')))),
    'setup' => $setup, 'model' => (string) $l['model'], 'voice' => $voice, 'voiceMode' => $voiceMode, 'voiceGender' => $voiceGender, 'voiceNote' => $voiceNote, 'expiresIn' => $minutes * 60,
    'resumption' => !empty($l['session_resumption']),
]);
