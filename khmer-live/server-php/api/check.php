<?php
/**
 * Installation self-test for the owner: open this page in a browser, type an access code, and it
 * makes one real call to each configured service and shows whether it worked and how long it took.
 * It costs a fraction of a cent. Keys are never shown.
 */
require __DIR__ . '/_lib.php';
require __DIR__ . '/_prompt.php';
require __DIR__ . '/_live.php';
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
        $dbs = kl_db_status($cfg);
        $rows[] = ['Database (optional: accounts and sync): ' . $dbs, $dbs === 'ok' || $dbs === 'not_configured', ['ok' => 'connected, tables installed', 'not_configured' => 'not set: the app works without it (no accounts, no sync)', 'needs_install' => 'connected: open install.php to create the tables', 'error' => 'cannot connect: check the database section of config.php'][$dbs] ?? ''];
        if ($cfg['azure']['key'] !== '') {
            $region = preg_replace('/[^a-z0-9]/', '', strtolower($cfg['azure']['region']));
            $t0 = microtime(true);
            [$st, $out, $err] = kl_curl($cfg['azure']['token_url'] ?? "https://{$region}.api.cognitive.microsoft.com/sts/v1.0/issueToken", ['Ocp-Apim-Subscription-Key: ' . $cfg['azure']['key'], 'Content-Length: 0'], '', 10);
            $rows[] = ["Azure Speech key ({$region}, plan " . strtoupper((string) $cfg['azure']['plan']) . ')', $st === 200 && $out !== '', $st === 200 ? round((microtime(true) - $t0) * 1000) . ' ms' : "HTTP {$st} {$err} — check the key and the region"];
            // 3.6: are the two Khmer voices really offered to this key? (a list request: no characters are used)
            if ($st === 200) {
                $vc = curl_init($cfg['azure']['voices_url'] ?? "https://{$region}.tts.speech.microsoft.com/cognitiveservices/voices/list");
                curl_setopt_array($vc, [CURLOPT_RETURNTRANSFER => true, CURLOPT_HTTPHEADER => ['Ocp-Apim-Subscription-Key: ' . $cfg['azure']['key']], CURLOPT_TIMEOUT => 12, CURLOPT_CONNECTTIMEOUT => 6]);
                $vout = curl_exec($vc); $vs = (int) curl_getinfo($vc, CURLINFO_RESPONSE_CODE); curl_close($vc);
                $list = json_decode((string) $vout, true);
                $km = [];
                if ($vs === 200 && is_array($list)) foreach ($list as $v) if (is_array($v) && ($v['Locale'] ?? '') === 'km-KH') $km[(string) ($v['ShortName'] ?? '')] = (string) ($v['Gender'] ?? '?');
                $want = [(string) ($cfg['azure']['voice_female'] ?? 'km-KH-SreymomNeural'), (string) ($cfg['azure']['voice_male'] ?? 'km-KH-PisethNeural')];
                $missing = array_values(array_filter($want, fn($n) => !isset($km[$n])));
                $rows[] = ['Khmer voices for Smart Dubbing (Azure)', $vs === 200 && !$missing,
                    $vs !== 200 ? "could not read the voice list (HTTP {$vs}); not verified" : 'Azure lists: ' . (implode(', ', array_map(fn($n, $g) => "$n ($g)", array_keys($km), $km)) ?: 'no Khmer voice') . ($missing ? ' — MISSING: ' . implode(', ', $missing) : ' — both configured voices are offered')];
            }
        } else $rows[] = ['Azure Speech key', true, 'not set (optional): the Khmer voice will be the phone\'s own voice, or subtitles only'];
        // 4.2: the other Azure resources (a token request each: no characters are used). Two keys of one resource
        // share one allowance: give them the same quota_group (docs/AZURE_RESOURCES_4.2.md).
        foreach (kl_azure_resources($cfg) as $r) {
            if ($r['index'] === 0) continue;
            $t0 = microtime(true);
            [$st, $out, $err] = kl_curl((string) ($r['token_url'] ?? "https://{$r['region']}.api.cognitive.microsoft.com/sts/v1.0/issueToken"), ['Ocp-Apim-Subscription-Key: ' . $r['key'], 'Content-Length: 0'], '', 10);
            $rows[] = ["Azure resource '{$r['name']}' ({$r['region']}, plan {$r['plan']}, priority {$r['priority']}" . ($r['enabled'] ? '' : ', DISABLED') . ')', !$r['enabled'] || ($st === 200 && $out !== ''),
                $st === 200 ? round((microtime(true) - $t0) * 1000) . ' ms' . ($r['groupNamed'] ? ' — shares the allowance of quota group ' . substr($r['group'], 2) : ' — counted as its own allowance') : "HTTP {$st} {$err} — check the key and the region"];
        }
        $gv = kl_gtts_cfg($cfg);
        $rows[] = ['Gemini voice (4.2, free tier, Live media)', true, ['off' => 'off (optional)', 'no_key' => 'enabled but no key is set', 'billing_unconfirmed' => 'NOT used: confirm billing_disabled => true only after checking that the key\'s Google project has no billing account', 'no_model' => 'no model configured', 'ok' => 'on — ' . implode(', ', $gv['models']) . '; voices ' . ($gv['voice_female'] && $gv['voice_male'] ? "female {$gv['voice_female']}, male {$gv['voice_male']}" : 'not chosen yet (Settings → Voice → Compare voices)') . '; free-tier limits ' . (array_filter((array) $gv['limits']) ? 'from config.php' : 'unknown: copy them from aistudio.google.com/rate-limit')][$gv['reason']] ?? $gv['reason']];
        $ls = kl_live_status($cfg, 'tv', false);
        $rows[] = ['Gemini Live (experimental engine)', true, $ls['available'] ? 'on — ' . $ls['model'] . ', used today about ' . $ls['usedMinutes'] . ' of ' . $ls['capMinutes'] . ' min (this server\'s own estimate; never tested from here)' : ['off' => 'off (optional): the Standard engine is used', 'no_key' => 'enabled but no key is set', 'billing_unconfirmed' => 'NOT used: set billing_disabled => true only after checking that the key\'s Google project has no billing account', 'daily_cap' => 'paused: this server\'s daily cap is reached', 'cooling' => 'paused: Google reported that the free allowance is used up'][$ls['reason']] ?? $ls['reason']];
        $rows[] = ['Spending mode: ' . strtoupper((string) $cfg['spending_mode']), true, $cfg['spending_mode'] === 'free' ? 'paid services are never used' : 'paid services may be used within the budget'];
        // one tiny real request to every provider, whatever its tier: this page is run by the owner on purpose
        $silence = 'RIFF' . pack('V', 36 + 32000) . 'WAVEfmt ' . pack('VvvVVvv', 16, 1, 1, 16000, 32000, 2, 16) . 'data' . pack('V', 32000) . str_repeat("\0", 32000);
        foreach (kl_providers($cfg, 'whisper') as $p) {
            $bd = 'kl' . bin2hex(random_bytes(8));
            $body = "--{$bd}\r\nContent-Disposition: form-data; name=\"model\"\r\n\r\n{$p['model']}\r\n--{$bd}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"a.wav\"\r\nContent-Type: audio/wav\r\n\r\n{$silence}\r\n--{$bd}--\r\n";
            $r = kl_post(rtrim($p['base_url'], '/') . '/audio/transcriptions', ['Authorization: Bearer ' . ($p['api_key'] ?? ''), 'Content-Type: multipart/form-data; boundary=' . $bd], $body, 25);
            $rep = kl_reported($r['headers'], time());
            $rows[] = ["Recognition ({$p['tier']}): {$p['name']}", $r['status'] === 200, $r['status'] === 200 ? round($r['ms']) . ' ms' . (isset($rep['remainingRequests']) ? ' — provider reports ' . $rep['remainingRequests'] . ' requests left' : '') : "HTTP {$r['status']} {$r['error']} " . mb_substr(strip_tags($r['body']), 0, 160)];
        }
        if (!kl_has_stt($cfg)) $rows[] = ['Speech recognition', false, 'none configured: recognition is SIMULATED'];
        if (!count(kl_providers($cfg, 'llm'))) $rows[] = ['Translation service', false, 'none configured: translation is SIMULATED'];
        foreach (kl_providers($cfg, 'llm') as $p) {
            $r = kl_post(rtrim($p['base_url'], '/') . '/chat/completions', ['Content-Type: application/json', 'Authorization: Bearer ' . ($p['api_key'] ?? '')], json_encode([
                'model' => $p['model'],
                'messages' => [['role' => 'system', 'content' => kl_system_prompt('tv', 'everyday', 'km', '')], ['role' => 'user', 'content' => kl_user_prompt('Bonsoir à tous, voici les titres de ce soir.', 'fr', true, [])]],
            ]), 25);
            $j = json_decode($r['body'], true);
            $text = is_array($j) ? ($j['choices'][0]['message']['content'] ?? '') : '';
            $rep = kl_reported($r['headers'], time());
            $rows[] = ["Translation ({$p['tier']}): {$p['name']}", $r['status'] === 200 && $text !== '', $r['status'] === 200 ? round($r['ms']) . ' ms — ' . $text . (isset($rep['remainingRequests']) ? ' — provider reports ' . $rep['remainingRequests'] . ' requests left' : '') : "HTTP {$r['status']} {$r['error']} " . mb_substr(strip_tags($r['body']), 0, 160)];
        }
        [$day, $month] = kl_store('router', fn(array &$d) => [kl_day_state($d), kl_month_state($d)]);
        $rows[] = ['Paid spending', true, 'today $' . number_format($day['paidUsd'], 2) . ' of $' . number_format((float) $cfg['budget']['daily_usd'], 2) . ' · this month $' . number_format($month['paidUsd'], 2) . ' of $' . number_format((float) $cfg['budget']['monthly_usd'], 2)];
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
