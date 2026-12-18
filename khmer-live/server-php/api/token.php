<?php
/**
 * POST {purpose: 'stt'|'tts', mode, confidential, avoid?} -> {token, region, expiresIn, res, resName, plan}
 * Issues a short-lived Azure Speech authorization token (valid 10 minutes) so the phone can talk
 * to Azure directly. The subscription key stays here.
 *
 * 4.2: several Azure resources (_voice.php). The first usable one by priority answers; a refused key or a
 * hiccup moves on to the next. `res` names the resource so the phone can report its usage and refusals against
 * it (usage.php); `avoid` = a resource id the phone just saw refused, skipped for this request.
 * Refused honestly (4.1.1 rules): 402 only when every free allowance is used up, 429 for a brief limit,
 * 503 provider_unavailable + Retry-After when the resources are failing. FREE mode never uses a paid plan.
 */
require __DIR__ . '/_lib.php';
[$cfg] = kl_begin('POST');
$b = kl_body(1024);
$ctx = kl_ctx($cfg, $b);
$use = ($b['purpose'] ?? '') === 'tts' ? 'tts' : 'stt';
$avoid = is_string($b['avoid'] ?? null) ? substr((string) $b['avoid'], 0, 48) : '';
if (!kl_azure_resources($cfg)) kl_fail(503, 'provider_unavailable', 'Azure Speech is not configured');
if (!kl_rate('token', 40, 600)) kl_fail(429, 'too_many_requests');

$why = null;
$list = kl_store('router', function (array &$d) use ($cfg, $use, $ctx, &$why) { return kl_azure_pick($cfg, $d, $use, $ctx['mode'], $ctx['confidential'], $why); });
if (!$list) {
    if (($why['reason'] ?? '') === 'none') kl_fail(503, 'provider_unavailable', 'Azure is not enabled for this use');
    kl_refuse($why);
}
// the resource the phone just saw refused goes last (it may still be the only one)
usort($list, fn($a, $b) => ($a['id'] === $avoid) <=> ($b['id'] === $avoid));

foreach (array_slice($list, 0, 3) as $r) {
    $url = $r['token_url'] ?? "https://{$r['region']}.api.cognitive.microsoft.com/sts/v1.0/issueToken";
    [$status, $out, $err] = kl_curl((string) $url, ['Ocp-Apim-Subscription-Key: ' . $r['key'], 'Content-Length: 0'], '', 10);
    if ($status === 200 && $out !== '') {
        kl_store('router', function (array &$d) use ($cfg, $r) { kl_azure_note($cfg, $d, $r['id'], 'ok'); $s = &kl_azs($d, $r['id']); $s['tokens']++; });
        kl_json(['token' => $out, 'region' => $r['region'], 'expiresIn' => 600, 'res' => $r['id'], 'resName' => $r['name'], 'plan' => $r['plan']]);
    }
    // 401/403: the key is refused; 429 on the token service: a brief limit (NOT the monthly allowance — 4.1.x
    // took it for "used up until next month"); anything else: an outage for half a minute.
    $kind = $status === 401 || $status === 403 ? 'auth' : ($status === 429 ? 'rate' : 'error');
    kl_store('router', fn(array &$d) => kl_azure_note($cfg, $d, $r['id'], $kind));
    error_log('[khmer-live] azure token refused: ' . $r['name'] . ' HTTP ' . $status . ' ' . $err);
}
// every resource tried failed just now: say what waiting will do
$why = null;
if (!kl_store('router', function (array &$d) use ($cfg, $use, $ctx, &$why) { return kl_azure_pick($cfg, $d, $use, $ctx['mode'], $ctx['confidential'], $why); })) kl_refuse($why);
header('Retry-After: 5');
kl_fail(502, 'provider_unavailable', 'Azure did not issue a token', ['cause' => 'provider_error', 'retryAfter' => 5, 'resetAt' => time() + 5]);
