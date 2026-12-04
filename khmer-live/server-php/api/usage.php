<?php
/**
 * POST {listenSeconds, azureSttSeconds, azureTtsChars} -> {ok}
 * The phone talks to Azure directly, so it reports what it used there; this is what the free
 * monthly allowance and the dashboard are estimated from. (Translation and recording-based
 * recognition are counted by the server itself.)
 */
require __DIR__ . '/_lib.php';
[$cfg] = kl_begin('POST');
$b = kl_body(1024);
$listen = min(900.0, max(0.0, (float) ($b['listenSeconds'] ?? 0)));
$stt = min(900.0, max(0.0, (float) ($b['azureSttSeconds'] ?? 0)));
$chars = min(100000, max(0, (int) ($b['azureTtsChars'] ?? 0)));
$gem = min(900.0, max(0.0, (float) ($b['geminiSeconds'] ?? 0))); // 3.5: seconds streamed to Gemini Live (for this server's daily safety cap)
kl_store('router', function (array &$d) use ($cfg, $listen, $stt, $chars, $gem) {
    kl_day_state($d); kl_month_state($d);
    $day = gmdate('Y-m-d'); $month = gmdate('Y-m');
    $d['days'][$day]['listenSeconds'] += $listen;
    $d['days'][$day]['ttsChars'] += $chars;
    $d['days'][$day]['geminiSeconds'] = (float) ($d['days'][$day]['geminiSeconds'] ?? 0) + $gem;
    $d['months'][$month]['listenSeconds'] += $listen;
    $d['months'][$month]['azureSttSeconds'] += $stt;
    $d['months'][$month]['azureTtsChars'] += $chars;
    if (strtoupper((string) $cfg['azure']['plan']) === 'S0') {
        $usd = $stt / 3600 * $cfg['azure']['stt_per_hour_usd'] + $chars / 1e6 * $cfg['azure']['tts_per_million_chars_usd'];
        $d['days'][$day]['paidUsd'] += $usd; $d['months'][$month]['paidUsd'] += $usd;
    }
});
kl_json(['ok' => true]);
