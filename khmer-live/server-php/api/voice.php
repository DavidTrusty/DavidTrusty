<?php
/**
 * POST {text, voice: 'female'|'male'|<preset>, style?: natural|calm|lively|serious|gentle, rate?: 0.8–1.3,
 *       kind?: tv|interpreter|…, confidential?: bool}
 *   -> 200 audio/L16 (raw PCM16LE, 24 kHz, mono), headers X-KL-Provider (model) and X-KL-Voice (preset);
 *      or a JSON refusal (kl_refuse: 402 free_exhausted / 429 rate_limited / 503 provider_unavailable / 403 not_approved).
 *
 * 4.2: Gemini text-to-speech for the Standard engine, through this server because the permanent key must stay
 * here. Free tier only (kl_gtts_cfg: enabled + key + billing_disabled); never for confidential sessions (Google
 * may use free-tier content). Models are router providers ('gtts'), tried in the configured order; every call is
 * recorded so limits and outages are told apart (4.1.1). The text is sent to Google once and forgotten: nothing
 * is stored or logged here. The style sent to Google is built HERE from a short list, never taken from the phone.
 *
 * Request and response follow Google's speech-generation guide (Interactions API, read 18 Dec 2026):
 * POST {url} with x-goog-api-key; body {model, input:[{type:user_input, content:[{type:text, text, annotations:
 * [{type:speech_metadata, style}]}]}], response_format:{type:audio, mime_type:audio/l16, sample_rate:24000},
 * generation_config:{speech_config:[{voice}]}}; audio = base64 in steps[type=model_output].content[type=audio].data.
 * NEVER RUN against the real service in the build environment.
 */
require __DIR__ . '/_lib.php';
[$cfg] = kl_begin('POST');
$b = kl_body(8192);
$ctx = kl_ctx($cfg, $b);
$g = kl_gtts_cfg($cfg);
if (!$g['available']) kl_fail(503, 'provider_unavailable', 'Gemini voice is not set up', ['cause' => 'config', 'reason' => $g['reason']]);
// public content only: a confidential session never reaches Google's free tier
if ($ctx['confidential']) kl_refuse(['reason' => 'not_approved']);
$kind = in_array($b['kind'] ?? 'tv', ['tv', 'meeting', 'conversation', 'interpreter', 'preview'], true) ? (string) ($b['kind'] ?? 'tv') : 'tv';
// Live media only unless the owner allowed more kinds; 'preview' = Settings → Voice → Compare voices (fixed sample sentences)
if ($kind !== 'preview' && !in_array($kind, (array) $g['kinds'], true)) kl_refuse(['reason' => 'not_approved']);

$text = trim(preg_replace('/\s+/u', ' ', (string) ($b['text'] ?? '')));
if ($text === '' || mb_strlen($text) > (int) $g['max_chars']) kl_fail(400, 'bad_request', 'text');
$want = (string) ($b['voice'] ?? 'female');
$voice = match (true) {
    $want === 'male' => $g['voice_male'] ?: ($g['voices'][0] ?? ''),
    $want === 'female' => $g['voice_female'] ?: ($g['voices'][0] ?? ''),
    in_array($want, $g['voices'], true) => $want,   // a preset the user chose in Compare voices
    default => $g['voices'][0] ?? '',
};
if ($voice === '') kl_fail(503, 'provider_unavailable', 'no Gemini voice configured', ['cause' => 'config']);
$rate = max(0.8, min(1.3, (float) ($b['rate'] ?? 1.0)));
$style = [
    'natural' => 'natural, warm and clear', 'calm' => 'calm and gentle', 'lively' => 'lively and expressive',
    'serious' => 'serious and steady, like a news reader', 'gentle' => 'soft and gentle',
][(string) ($b['style'] ?? 'natural')] ?? 'natural, warm and clear';
$pace = $rate < 0.95 ? ', speaking a little slowly' : ($rate > 1.08 ? ', speaking a little faster' : '');

if (!kl_rate('voice', 90, 60)) kl_fail(429, 'too_many_requests', '', ['cause' => 'rate_limit', 'retryAfter' => 5]);
$cap = (int) $g['daily_chars_cap'];
if ($cap > 0 && kl_store('router', fn(array &$d) => kl_gtts_day($d))['chars'] >= $cap) kl_refuse(['reason' => 'exhausted', 'resetAt' => kl_next_day('UTC')]);

$gcfg = kl_with_gtts($cfg);
$why = null;
$providers = kl_candidates($gcfg, 'gtts', 'free', false, $why);
if (!$providers) kl_refuse($why);

@set_time_limit(40);
$pcm = null; $used = null;
foreach (array_slice($providers, 0, 2) as $p) {
    $body = json_encode([
        'model' => $p['model'],
        'input' => [['type' => 'user_input', 'content' => [['type' => 'text', 'text' => $text,
            'annotations' => [['type' => 'speech_metadata', 'style' => $style . $pace]]]]]],
        'response_format' => ['type' => 'audio', 'mime_type' => 'audio/l16', 'sample_rate' => 24000],
        'generation_config' => ['speech_config' => [['voice' => $voice]]],
    ], JSON_UNESCAPED_UNICODE);
    $r = kl_post($p['base_url'], ['Content-Type: application/json', 'x-goog-api-key: ' . $p['api_key']], (string) $body, 30);
    $audio = $r['status'] === 200 ? kl_gtts_audio((string) $r['body']) : null;
    $ok = $audio !== null && strlen($audio) >= 480; // at least 10 ms of sound
    kl_record($gcfg, $p, $ok ? 200 : ($r['status'] === 200 ? 502 : ($r['status'] ?: 599)), $r['headers'], $r['ms'], $ok ? ['audio' => strlen($audio) / 48000] : [], $r['body']);
    if ($ok) { $pcm = $audio; $used = $p['name']; break; }
    error_log('[khmer-live] gemini voice failed: ' . $p['name'] . ' HTTP ' . $r['status'] . ' ' . $r['error']);
}
if ($pcm === null) {
    $why = null;
    if (!kl_candidates($gcfg, 'gtts', 'free', false, $why)) kl_refuse($why);
    header('Retry-After: 5');
    kl_fail(502, 'provider_unavailable', 'Gemini voice failed', ['cause' => 'provider_error', 'retryAfter' => 5, 'resetAt' => time() + 5]);
}
$n = mb_strlen($text);
kl_store('router', function (array &$d) use ($n) {
    kl_day_state($d); $day = gmdate('Y-m-d');
    $d['days'][$day]['gttsChars'] = (int) ($d['days'][$day]['gttsChars'] ?? 0) + $n;
    $d['days'][$day]['gttsRequests'] = (int) ($d['days'][$day]['gttsRequests'] ?? 0) + 1;
});
http_response_code(200);
header('Content-Type: audio/L16; rate=24000; channels=1');
header('X-KL-Provider: ' . $used);
header('X-KL-Voice: ' . $voice);
header('Content-Length: ' . strlen($pcm));
echo $pcm;

/**
 * The PCM in Google's answer: base64 `data` of the last audio content of the model output. A WAV answer (some
 * models ignore mime_type) is reduced to its 'data' chunk; anything that is not 16-bit 24 kHz mono is refused.
 */
function kl_gtts_audio(string $json): ?string {
    $j = json_decode($json, true);
    if (!is_array($j)) return null;
    $found = null;
    $walk = function ($v) use (&$walk, &$found): void {
        if (!is_array($v)) return;
        if (($v['type'] ?? null) === 'audio' && is_string($v['data'] ?? null)) $found = $v['data'];
        foreach ($v as $x) if (is_array($x)) $walk($x);
    };
    $steps = is_array($j['steps'] ?? null) ? array_filter($j['steps'], fn($s) => is_array($s) && ($s['type'] ?? '') === 'model_output') : [];
    $walk($steps ?: $j);
    if ($found === null) return null;
    $raw = base64_decode($found, true);
    if ($raw === false || $raw === '') return null;
    if (str_starts_with($raw, 'RIFF') && substr($raw, 8, 4) === 'WAVE') {
        $pos = 12; $fmtOk = false;
        while ($pos + 8 <= strlen($raw)) {
            $id = substr($raw, $pos, 4); $size = unpack('V', substr($raw, $pos + 4, 4))[1];
            if ($id === 'fmt ') { $f = unpack('vfmt/vch/Vrate/Vbyterate/valign/vbits', substr($raw, $pos + 8, 16)); $fmtOk = $f['fmt'] === 1 && $f['ch'] === 1 && $f['rate'] === 24000 && $f['bits'] === 16; }
            if ($id === 'data') return $fmtOk ? substr($raw, $pos + 8, $size) : null;
            $pos += 8 + $size + ($size % 2);
        }
        return null;
    }
    return strlen($raw) % 2 === 0 ? $raw : substr($raw, 0, -1);
}
