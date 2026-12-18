<?php
/**
 * POST {listenSeconds, azureSttSeconds, azureTtsChars, geminiSeconds?,
 *       azureRes?, azureRefused?: {res, kind: quota|rate|auth|error, use?: tts|stt},
 *       voiceChars?: {azure, gemini, local, device}, voiceSwitches?} -> {ok}
 * The phone talks to Azure directly, so it reports what it used there; this is what the free
 * monthly allowance and the dashboard are estimated from. (Translation and recording-based
 * recognition are counted by the server itself.)
 * 4.2: usage is counted against the Azure resource that served it (`azureRes`, from token.php), Azure's own
 * refusals are reported back (`azureRefused`: the provider's word wins over this server's count), and the
 * characters each voice provider spoke plus the number of voice switches feed the capacity dashboard.
 * Counts only: never text, never audio.
 */
require __DIR__ . '/_lib.php';
[$cfg] = kl_begin('POST');
$b = kl_body(2048);
$listen = min(900.0, max(0.0, (float) ($b['listenSeconds'] ?? 0)));
$stt = min(900.0, max(0.0, (float) ($b['azureSttSeconds'] ?? 0)));
$chars = min(100000, max(0, (int) ($b['azureTtsChars'] ?? 0)));
$gem = min(900.0, max(0.0, (float) ($b['geminiSeconds'] ?? 0))); // 3.5: seconds streamed to Gemini Live (for this server's daily safety cap)
$res = is_string($b['azureRes'] ?? null) ? substr((string) $b['azureRes'], 0, 48) : null;
$ref = is_array($b['azureRefused'] ?? null) ? $b['azureRefused'] : null;
$refKind = in_array($ref['kind'] ?? '', ['quota', 'rate', 'auth', 'error'], true) ? (string) $ref['kind'] : null;
$refRes = is_string($ref['res'] ?? null) ? substr((string) $ref['res'], 0, 48) : null;
$refUse = ($ref['use'] ?? 'tts') === 'stt' ? 'stt' : 'tts';
$byProvider = [];
foreach (['azure', 'gemini', 'local', 'device'] as $k) $byProvider[$k] = min(100000, max(0, (int) ($b['voiceChars'][$k] ?? 0)));
$switches = min(100, max(0, (int) ($b['voiceSwitches'] ?? 0)));
if (!kl_rate('usage', 120, 600)) kl_fail(429, 'too_many_requests');

kl_store('router', function (array &$d) use ($cfg, $listen, $stt, $chars, $gem, $res, $refKind, $refRes, $refUse, $byProvider, $switches) {
    kl_day_state($d); kl_month_state($d);
    $day = gmdate('Y-m-d'); $month = gmdate('Y-m');
    $d['days'][$day]['listenSeconds'] += $listen;
    $d['days'][$day]['ttsChars'] += $chars;
    $d['days'][$day]['geminiSeconds'] = (float) ($d['days'][$day]['geminiSeconds'] ?? 0) + $gem;
    $d['months'][$month]['listenSeconds'] += $listen;
    $d['months'][$month]['azureSttSeconds'] += $stt;
    $d['months'][$month]['azureTtsChars'] += $chars;
    if ($chars > 0 || $stt > 0) kl_azure_count($cfg, $d, $res, $chars, $stt); // per quota group; adds the cost of a paid resource
    if ($refKind !== null && $refRes !== null) kl_azure_note($cfg, $d, $refRes, $refKind, $refUse);
    foreach ($byProvider as $k => $n) if ($n > 0) {
        $d['days'][$day]['voice'][$k] = (int) ($d['days'][$day]['voice'][$k] ?? 0) + $n;
        $d['months'][$month]['voice'][$k] = (int) ($d['months'][$month]['voice'][$k] ?? 0) + $n;
    }
    if ($switches > 0) {
        $d['days'][$day]['voiceSwitches'] = (int) ($d['days'][$day]['voiceSwitches'] ?? 0) + $switches;
        $d['months'][$month]['voiceSwitches'] = (int) ($d['months'][$month]['voiceSwitches'] ?? 0) + $switches;
    }
});
kl_json(['ok' => true]);
