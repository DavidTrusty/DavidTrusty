<?php
/**
 * POST (body = a short WAV recording, 16 kHz mono) -> {text, language}.
 * Used only when 'stt' => 'whisper': forwards the recording to an OpenAI-compatible
 * /audio/transcriptions endpoint. The audio is held in memory for the request and never written to disk.
 */
require __DIR__ . '/_lib.php';
[$cfg] = kl_begin('POST');
kl_guard_limit($cfg);
$w = $cfg['whisper'];
if ($w['base_url'] === '' || $w['model'] === '') kl_fail(503, 'provider_unavailable', 'Transcription is not configured');
$max = 1024 * 1024; // 30 s of 16 kHz mono 16-bit audio is 960 kB
$wav = file_get_contents('php://input', false, null, 0, $max + 1);
if ($wav === false || strlen($wav) < 1000 || strlen($wav) > $max || substr($wav, 0, 4) !== 'RIFF') kl_fail(400, 'bad_request', 'WAV expected');
$seconds = max(0, (strlen($wav) - 44) / 32000);

$boundary = 'kl' . bin2hex(random_bytes(12));
$part = fn(string $name, string $value) => "--{$boundary}\r\nContent-Disposition: form-data; name=\"{$name}\"\r\n\r\n{$value}\r\n";
$body = $part('model', $w['model']) . $part('response_format', 'verbose_json') . $part('temperature', '0')
    . "--{$boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"audio.wav\"\r\nContent-Type: audio/wav\r\n\r\n" . $wav . "\r\n--{$boundary}--\r\n";
[$status, $out, $err] = kl_curl(rtrim($w['base_url'], '/') . '/audio/transcriptions',
    ['Authorization: Bearer ' . $w['api_key'], 'Content-Type: multipart/form-data; boundary=' . $boundary], $body, 30);
kl_usage_add($cfg, ['sttSeconds' => $seconds]);
$j = json_decode($out, true);
if ($status !== 200 || !is_array($j)) {
    error_log('[khmer-live] transcribe failed: HTTP ' . $status . ' ' . $err);
    kl_fail($status === 429 ? 429 : 502, 'stt_failed', 'HTTP ' . $status);
}
kl_json(['text' => trim((string) ($j['text'] ?? '')), 'language' => strtolower((string) ($j['language'] ?? ''))]);
