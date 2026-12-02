<?php
/**
 * POST {text, srcLang, tgtLang, mode, register, endOfPhrase, context[]} -> streamed translation.
 *
 * The phone sends only the sentence and its settings; the prompt is built here, so this endpoint
 * cannot be used as a general-purpose chatbot. The configured OpenAI-compatible services are tried
 * in order: if one fails or is rate-limited before producing text, the next one is used.
 *
 * Response: text/plain, the translation as it is generated, then the byte 0x1E and a JSON trailer
 * {"ok":true,"provider":…} or {"error":…}. Works the same if the host buffers the response.
 */
require __DIR__ . '/_lib.php';
require __DIR__ . '/_prompt.php';
[$cfg] = kl_begin('POST');
kl_guard_limit($cfg);
if (!count($cfg['llm'])) kl_fail(503, 'provider_unavailable', 'No translation service is configured');
$b = kl_body(32768);

$text = trim((string) ($b['text'] ?? ''));
if ($text === '' || mb_strlen($text) > 4000) kl_fail(400, 'bad_request', 'text');
$lang = fn($v) => preg_match('/^[a-z]{2,3}$/', (string) $v) ? (string) $v : 'und';
$src = $lang($b['srcLang'] ?? ''); $tgt = $lang($b['tgtLang'] ?? 'km');
$mode = in_array($b['mode'] ?? '', ['tv', 'meeting', 'conversation'], true) ? $b['mode'] : 'tv';
$register = ($b['register'] ?? '') === 'formal' ? 'formal' : 'everyday';
$context = [];
foreach (array_slice(is_array($b['context'] ?? null) ? $b['context'] : [], -6) as $c) {
    if (is_array($c) && isset($c['src'], $c['tgt'])) $context[] = ['src' => mb_substr((string) $c['src'], 0, 1000), 'tgt' => mb_substr((string) $c['tgt'], 0, 1500)];
}
$system = kl_system_prompt($mode, $register, $tgt, (string) $cfg['glossary']);
$user = kl_user_prompt($text, $src, !empty($b['endOfPhrase']), $context);

@set_time_limit(60);
while (ob_get_level() > 0) @ob_end_clean();
if (function_exists('apache_setenv')) @apache_setenv('no-gzip', '1');
header('Content-Type: text/plain; charset=utf-8');
header('X-Accel-Buffering: no');
header('Content-Encoding: identity');

$sent = 0; $lastError = ''; $used = null; $in = 0; $out = 0;
foreach ($cfg['llm'] as $p) {
    $buf = ''; $raw = '';
    $ch = curl_init(rtrim($p['base_url'], '/') . '/chat/completions');
    curl_setopt_array($ch, [
        CURLOPT_POST => true,
        CURLOPT_HTTPHEADER => ['Content-Type: application/json', 'Authorization: Bearer ' . ($p['api_key'] ?? '')],
        CURLOPT_POSTFIELDS => json_encode([
            'model' => $p['model'], 'stream' => true,
            'messages' => [['role' => 'system', 'content' => $system], ['role' => 'user', 'content' => $user]],
        ] + (isset($p['extra']) && is_array($p['extra']) ? $p['extra'] : []), JSON_UNESCAPED_UNICODE),
        CURLOPT_CONNECTTIMEOUT => 5, CURLOPT_TIMEOUT => 25,
        CURLOPT_WRITEFUNCTION => function ($ch, string $data) use (&$buf, &$raw, &$sent, &$in, &$out) {
            if ((int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE) !== 200) { if (strlen($raw) < 600) $raw .= $data; return strlen($data); }
            $buf .= $data;
            while (($nl = strpos($buf, "\n")) !== false) {
                $line = trim(substr($buf, 0, $nl)); $buf = substr($buf, $nl + 1);
                if (!str_starts_with($line, 'data:')) continue;
                $j = json_decode(trim(substr($line, 5)), true);
                if (!is_array($j)) continue;
                $d = $j['choices'][0]['delta']['content'] ?? '';
                if (is_string($d) && $d !== '') { echo str_replace("\x1e", '', $d); $sent += strlen($d); flush(); }
                if (isset($j['usage'])) { $in = (int) ($j['usage']['prompt_tokens'] ?? $in); $out = (int) ($j['usage']['completion_tokens'] ?? $out); }
            }
            return strlen($data);
        },
    ]);
    curl_exec($ch);
    $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    $err = curl_error($ch);
    curl_close($ch);
    if ($status === 200 && ($sent > 0 || $err === '')) { $used = $p['name'] ?? $p['model']; break; }
    $lastError = ($p['name'] ?? $p['model']) . ': HTTP ' . $status . ' ' . $err;
    error_log('[khmer-live] translate provider failed: ' . $lastError);
    if ($sent > 0) break; // text already went out: do not start a second, different translation
}
// usage for the spending limit (estimated when the service does not report it)
if (!$in) $in = (int) ceil((strlen($system) + strlen($user)) / 3);
if (!$out) $out = (int) ceil($sent / 2);
kl_usage_add($cfg, ['llmIn' => $in, 'llmOut' => $out]);
echo "\x1e" . json_encode($used !== null ? ['ok' => true, 'provider' => $used] : ['error' => 'translate_failed', 'message' => $lastError]);
