<?php
/**
 * Installation self-test for the owner: open this page in a browser, type an access code, and it
 * makes one real call to each configured service and shows whether it worked and how long it took.
 * It costs a fraction of a cent. Keys are never shown.
 */
require __DIR__ . '/_lib.php';
require __DIR__ . '/_prompt.php';
$cfg = kl_config();
kl_guard_https($cfg);
header('Content-Type: text/html; charset=utf-8');
$h = fn($s) => htmlspecialchars((string) $s, ENT_QUOTES, 'UTF-8');
$rows = [];
$error = '';

if (($_SERVER['REQUEST_METHOD'] ?? '') === 'POST') {
    $code = trim((string) ($_POST['code'] ?? ''));
    $ok = false;
    if (kl_rate('auth', 8, 300, false)) {
        foreach ($cfg['access_codes'] as $c => $n) if (strlen((string) $c) >= 6 && hash_equals((string) $c, $code)) $ok = true;
        if (!$ok && kl_dev_open($cfg) && $code === '000000') $ok = true;
        if (!$ok) kl_rate('auth', 8, 300);
    }
    if (!$ok) $error = 'Wrong access code (or too many attempts — wait 5 minutes).';
    else {
        $rows[] = ['PHP ' . PHP_VERSION, PHP_VERSION_ID >= 80000, PHP_VERSION_ID >= 80000 ? '' : 'PHP 8.0 or newer is required'];
        $rows[] = ['cURL extension', function_exists('curl_init'), ''];
        $rows[] = ['HTTPS', kl_is_https(), kl_is_https() ? '' : 'the microphone only works over https'];
        $rows[] = ['config.php found', $cfg['_configured'], $cfg['_configured'] ? '' : 'copy config.sample.php to config.php'];
        $dir = kl_data(); if (!is_dir($dir)) @mkdir($dir, 0700, true);
        $rows[] = ['data folder writable', is_writable($dir), ''];
        if ($cfg['azure']['key'] !== '') {
            $region = preg_replace('/[^a-z0-9]/', '', strtolower($cfg['azure']['region']));
            $t0 = microtime(true);
            [$st, $out, $err] = kl_curl($cfg['azure']['token_url'] ?? "https://{$region}.api.cognitive.microsoft.com/sts/v1.0/issueToken", ['Ocp-Apim-Subscription-Key: ' . $cfg['azure']['key'], 'Content-Length: 0'], '', 10);
            $rows[] = ["Azure Speech key ({$region})", $st === 200 && $out !== '', $st === 200 ? round((microtime(true) - $t0) * 1000) . ' ms' : "HTTP {$st} {$err} — check the key and the region"];
        } else $rows[] = ['Azure Speech key', false, 'not set: speech recognition and the Khmer voice are SIMULATED'];
        if (!count($cfg['llm'])) $rows[] = ['Translation service', false, 'none configured: translation is SIMULATED'];
        foreach ($cfg['llm'] as $p) {
            $t0 = microtime(true);
            [$st, $out, $err] = kl_curl(rtrim($p['base_url'], '/') . '/chat/completions', ['Content-Type: application/json', 'Authorization: Bearer ' . ($p['api_key'] ?? '')], json_encode([
                'model' => $p['model'],
                'messages' => [['role' => 'system', 'content' => kl_system_prompt('tv', 'everyday', 'km', '')], ['role' => 'user', 'content' => kl_user_prompt('Bonsoir à tous, voici les titres de ce soir.', 'fr', true, [])]],
            ]), 25);
            $j = json_decode($out, true);
            $text = is_array($j) ? ($j['choices'][0]['message']['content'] ?? '') : '';
            $rows[] = ['Translation: ' . ($p['name'] ?? $p['model']), $st === 200 && $text !== '', $st === 200 ? round((microtime(true) - $t0) * 1000) . ' ms — ' . $text : "HTTP {$st} {$err} " . mb_substr(strip_tags($out), 0, 160)];
        }
        $u = kl_usage_add($cfg, []);
        $rows[] = ['Spending today', !$u['blocked'], '$' . number_format($u['dayUsd'], 2) . ' of $' . number_format($u['dayLimitUsd'], 2) . ' · this month $' . number_format($u['monthUsd'], 2) . ($u['blocked'] ? ' — ' . $u['blocked'] : '')];
    }
}
?><!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>Khmer Live — installation check</title>
<style>body{font:16px/1.5 system-ui,sans-serif;background:#081425;color:#f2f7ff;max-width:720px;margin:0 auto;padding:24px}
h1{font-size:22px}input,button{font:inherit;padding:12px 14px;border-radius:10px;border:1px solid #22406f;background:#10223f;color:#f2f7ff}
button{background:#2ed8a7;color:#04241b;border:0;font-weight:700;cursor:pointer}table{width:100%;border-collapse:collapse;margin-top:20px}
td{padding:10px 8px;border-bottom:1px solid #22406f;vertical-align:top}.ok{color:#2ed8a7}.no{color:#ff6b6b}.err{color:#ff6b6b;margin-top:12px}small{color:#a9bcd8}</style></head><body>
<h1>Khmer Live — installation check</h1>
<form method="post"><input type="password" name="code" placeholder="Access code" autocomplete="off" required> <button>Run the check</button></form>
<?php if ($error): ?><p class="err"><?= $h($error) ?></p><?php endif; ?>
<?php if ($rows): ?><table><?php foreach ($rows as [$name, $ok, $note]): ?>
<tr><td class="<?= $ok ? 'ok' : 'no' ?>"><?= $ok ? '✓' : '✗' ?></td><td><?= $h($name) ?></td><td><small><?= $h($note) ?></small></td></tr>
<?php endforeach; ?></table><?php endif; ?>
</body></html>
