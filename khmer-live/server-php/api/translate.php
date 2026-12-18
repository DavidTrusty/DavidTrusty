<?php
/**
 * POST {text, srcLang, tgtLang, mode, register, endOfPhrase, context[], spend, confidential}
 *   -> streamed translation.
 *
 * The phone sends only the sentence and its settings; the prompt is built here, so this endpoint
 * cannot be used as a general-purpose chatbot. Providers are chosen by the router: free ones until
 * their allowance is spent, paid ones only if the owner's spending mode and budget allow it.
 *
 * Response: text/plain, the translation as it is generated, then the byte 0x1E and a JSON trailer
 * {"ok":true,"provider":…} or {"error":…}. Works the same if the host buffers the response.
 */
require __DIR__ . '/_lib.php';
require __DIR__ . '/_prompt.php';
[$cfg] = kl_begin('POST');
$b = kl_body(32768);
$ctx = kl_ctx($cfg, ['mode' => $b['spend'] ?? null, 'confidential' => $b['confidential'] ?? false]);

$text = trim((string) ($b['text'] ?? ''));
if ($text === '' || mb_strlen($text) > 4000) kl_fail(400, 'bad_request', 'text');
$lang = fn($v) => preg_match('/^[a-z]{2,3}$/', (string) $v) ? (string) $v : 'und';
$src = $lang($b['srcLang'] ?? ''); $tgt = $lang($b['tgtLang'] ?? 'km');
$mode = in_array($b['mode'] ?? '', ['tv', 'meeting', 'conversation'], true) ? $b['mode'] : 'tv';
$register = kl_register($b['register'] ?? '');
$context = [];
foreach (array_slice(is_array($b['context'] ?? null) ? $b['context'] : [], -6) as $c) {
    if (is_array($c) && isset($c['src'], $c['tgt'])) $context[] = ['src' => mb_substr((string) $c['src'], 0, 1000), 'tgt' => mb_substr((string) $c['tgt'], 0, 1500)];
}
$context = kl_bounded_context($context);
// terminology: the owner's (config.php) first, then the user's own from the app
$userGlossary = trim(mb_substr((string) ($b['glossary'] ?? ''), 0, 2000));
$glossary = implode("\n", array_filter([trim((string) $cfg['glossary']), $userGlossary], fn($g) => $g !== ''));
$system = kl_system_prompt($mode, $register, $tgt, $glossary);
$user = kl_user_prompt($text, $src, !empty($b['endOfPhrase']), $context);

$why = null;
$providers = kl_candidates($cfg, 'llm', $ctx['mode'], $ctx['confidential'], $why);
if (!$providers) kl_refuse($why);

@set_time_limit(60);
while (ob_get_level() > 0) @ob_end_clean();
if (function_exists('apache_setenv')) @apache_setenv('no-gzip', '1');
header('Content-Type: text/plain; charset=utf-8');
header('X-Accel-Buffering: no');
header('Content-Encoding: identity');

$sent = 0; $used = null; $lastError = ''; $ms = 0;
foreach (array_slice($providers, 0, 4) as $p) {
    $buf = ''; $in = 0; $out = 0;
    $r = kl_post(rtrim($p['base_url'], '/') . '/chat/completions',
        ['Content-Type: application/json', 'Authorization: Bearer ' . ($p['api_key'] ?? '')],
        json_encode([
            'model' => $p['model'], 'stream' => true,
            'messages' => [['role' => 'system', 'content' => $system], ['role' => 'user', 'content' => $user]],
        ] + (isset($p['extra']) && is_array($p['extra']) ? $p['extra'] : []), JSON_UNESCAPED_UNICODE),
        25,
        function (string $data) use (&$buf, &$sent, &$in, &$out) {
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
        });
    $ok = $r['status'] === 200 && ($sent > 0 || $r['error'] === '');
    // tokens: the provider's own count when it sends one, otherwise an estimate
    if (!$in) $in = (int) ceil((strlen($system) + strlen($user)) / 3);
    if (!$out) $out = (int) ceil($sent / 2);
    $usd = ($in * (float) ($p['price_in'] ?? 0) + $out * (float) ($p['price_out'] ?? 0)) / 1e6;
    kl_record($cfg, $p, $ok ? 200 : ($r['status'] ?: 599), $r['headers'], $r['ms'], $ok ? ['tokens' => $in + $out, 'usd' => $usd] : [], $r['body'] ?? '');
    if ($ok) { $used = $p['name']; $ms = (int) round($r['ms']); break; }
    $lastError = $p['name'] . ': HTTP ' . $r['status'] . ' ' . $r['error'];
    error_log('[khmer-live] translate provider failed: ' . $lastError);
    if ($sent > 0) break; // text already went out: do not start a second, different translation
}
if ($used !== null) kl_store('router', function (array &$d) { kl_day_state($d); $d['days'][gmdate('Y-m-d')]['llmRequests']++; });
echo "\x1e" . json_encode($used !== null ? ['ok' => true, 'provider' => $used, 'ms' => $ms] : ['error' => 'translate_failed', 'cause' => 'provider_error', 'message' => $lastError]);
