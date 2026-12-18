<?php
/**
 * POST (body = a short WAV recording, 16 kHz mono) -> {text, language, provider, remaining…}
 * Headers: X-KL-Spend (mode), X-KL-Confidential (0|1), X-KL-Lang (language hint, optional),
 *          X-KL-Prompt (base64 of the preceding words, optional — keeps names and spelling consistent).
 *
 * Forwards the recording to an OpenAI-compatible /audio/transcriptions service chosen by the
 * router. The audio is held in memory for the request and never written to disk.
 */
require __DIR__ . '/_lib.php';
[$cfg] = kl_begin('POST');
$ctx = kl_ctx($cfg, ['mode' => $_SERVER['HTTP_X_KL_SPEND'] ?? null, 'confidential' => $_SERVER['HTTP_X_KL_CONFIDENTIAL'] ?? '0']);
$max = 1024 * 1024; // 30 s of 16 kHz mono 16-bit audio is 960 kB
$wav = file_get_contents('php://input', false, null, 0, $max + 1);
if ($wav === false || strlen($wav) < 1000 || strlen($wav) > $max || substr($wav, 0, 4) !== 'RIFF') kl_fail(400, 'bad_request', 'WAV expected');
$seconds = max(0, (strlen($wav) - 44) / 32000);
$hint = preg_match('/^[a-z]{2,3}$/', (string) ($_SERVER['HTTP_X_KL_LANG'] ?? '')) ? $_SERVER['HTTP_X_KL_LANG'] : '';
$prompt = mb_substr((string) base64_decode((string) ($_SERVER['HTTP_X_KL_PROMPT'] ?? ''), true), -400);
if ($prompt !== '' && !mb_check_encoding($prompt, 'UTF-8')) $prompt = '';

$why = null;
$providers = kl_candidates($cfg, 'whisper', $ctx['mode'], $ctx['confidential'], $why);
if (!$providers) kl_refuse($why);

/** Recognisers invent sentences when they hear only music or noise. Segment scores expose that. */
function kl_clean_transcript(array $j): string {
    $segs = $j['segments'] ?? null;
    if (!is_array($segs) || !$segs) return trim((string) ($j['text'] ?? ''));
    $keep = [];
    foreach ($segs as $s) {
        $noSpeech = (float) ($s['no_speech_prob'] ?? 0); $logprob = (float) ($s['avg_logprob'] ?? 0); $ratio = (float) ($s['compression_ratio'] ?? 1);
        if ($noSpeech > 0.6 && $logprob < -0.6) continue; // probably not speech at all
        if ($logprob < -1.3 || $ratio > 2.6) continue;     // a guess, or the same words looping
        $keep[] = trim((string) ($s['text'] ?? ''));
    }
    return trim(implode(' ', array_filter($keep, fn($t) => $t !== '')));
}

$boundary = 'kl' . bin2hex(random_bytes(12));
$part = fn(string $name, string $value) => "--{$boundary}\r\nContent-Disposition: form-data; name=\"{$name}\"\r\n\r\n{$value}\r\n";
$file = "--{$boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"audio.wav\"\r\nContent-Type: audio/wav\r\n\r\n" . $wav . "\r\n--{$boundary}--\r\n";

$last = 0;
foreach (array_slice($providers, 0, 3) as $p) {
    $body = $part('model', $p['model']) . $part('response_format', 'verbose_json') . $part('temperature', '0')
        . ($hint !== '' ? $part('language', $hint) : '') . ($prompt !== '' ? $part('prompt', $prompt) : '') . $file;
    $r = kl_post(rtrim($p['base_url'], '/') . '/audio/transcriptions',
        ['Authorization: Bearer ' . ($p['api_key'] ?? ''), 'Content-Type: multipart/form-data; boundary=' . $boundary], $body, 30);
    $j = json_decode($r['body'], true);
    $ok = $r['status'] === 200 && is_array($j);
    // some services bill a minimum length per request; count what they bill so the estimate is not optimistic
    $billed = max($seconds, (float) ($p['min_billed_seconds'] ?? 0));
    kl_record($cfg, $p, $ok ? 200 : ($r['status'] ?: 599), $r['headers'], $r['ms'], $ok ? ['audio' => $billed, 'usd' => $billed / 3600 * (float) ($p['price_per_hour_usd'] ?? 0)] : [], $r['body'] ?? '');
    if (!$ok) { $last = $r['status']; error_log('[khmer-live] transcribe provider failed: ' . $p['name'] . ' HTTP ' . $r['status'] . ' ' . $r['error']); continue; }
    $state = kl_store('router', function (array &$d) use ($p) { kl_day_state($d); $d['days'][gmdate('Y-m-d')]['sttRequests']++; return kl_pstate($d, $p); });
    // how many more recordings today: the provider's own number when it reports one, else our count
    $rep = $state['reported']['remainingRequests'] ?? null;
    $est = $p['limits']['rpd'] > 0 ? max(0, $p['limits']['rpd'] - $state['req']) : null;
    kl_json([
        'text' => kl_clean_transcript($j), 'language' => strtolower((string) ($j['language'] ?? '')), 'provider' => $p['name'],
        'remainingRequests' => $rep ?? $est, 'remainingSource' => $rep !== null ? 'reported' : ($est !== null ? 'estimated' : null),
        'rpm' => (int) $p['limits']['rpm'],
        'ms' => (int) round($r['ms']), // 3.4: time the recognition service took, for the app's latency diagnostics
    ]);
}
// every candidate failed just now: tell the phone whether waiting helps
$why = null;
if (!kl_candidates($cfg, 'whisper', $ctx['mode'], $ctx['confidential'], $why)) kl_refuse($why);
// 4.1.1: the recognition services failed (not this server, not the phone's connection): say so, and when to retry
header('Retry-After: 5');
kl_fail(502, 'stt_failed', 'HTTP ' . $last, ['cause' => 'provider_error', 'retryAfter' => 5]);
