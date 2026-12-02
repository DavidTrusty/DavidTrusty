<?php
/**
 * POST {purpose: 'stt'|'tts', mode, confidential} -> {token, region, expiresIn}
 * Issues a short-lived Azure Speech authorization token (valid 10 minutes) so the phone can talk
 * to Azure directly. The subscription key stays here. Refused when the free monthly allowance is
 * used up (FREE mode never continues on a paid plan) or the budget is reached.
 */
require __DIR__ . '/_lib.php';
[$cfg] = kl_begin('POST');
$b = kl_body(1024);
$ctx = kl_ctx($cfg, $b);
$use = ($b['purpose'] ?? '') === 'tts' ? 'tts' : 'stt';
if ($cfg['azure']['key'] === '') kl_fail(503, 'provider_unavailable', 'Azure Speech is not configured');
[$a, $budget] = kl_store('router', fn(array &$d) => [kl_azure($cfg, $d, $use), kl_budget_block($cfg, $d)]);
if (!$a['enabled']) kl_fail(503, 'provider_unavailable', 'Azure is not enabled for this use');
if ($ctx['confidential'] && !$a['confidential_ok']) kl_refuse(['reason' => 'not_approved']);
if ($a['tier'] === 'paid' && $ctx['mode'] === 'free') kl_refuse(['reason' => 'exhausted', 'resetAt' => 0]);
if ($a['tier'] === 'paid' && $budget !== null) kl_refuse(['reason' => 'budget', 'resetAt' => kl_next_day('UTC')]);
if ($a['left'] <= 0) kl_refuse(['reason' => 'exhausted', 'resetAt' => $a['resetAt']]);
if (!kl_rate('token', 40, 600)) kl_fail(429, 'too_many_requests');
$region = preg_replace('/[^a-z0-9]/', '', strtolower($cfg['azure']['region']));
$url = $cfg['azure']['token_url'] ?? "https://{$region}.api.cognitive.microsoft.com/sts/v1.0/issueToken";
[$status, $out, $err] = kl_curl($url, ['Ocp-Apim-Subscription-Key: ' . $cfg['azure']['key'], 'Content-Length: 0'], '', 10);
if ($status === 429) kl_refuse(['reason' => 'exhausted', 'resetAt' => kl_next_month()]);
if ($status !== 200 || $out === '') kl_fail(502, 'provider_unavailable', 'Azure refused the key (HTTP ' . $status . ') ' . $err);
kl_json(['token' => $out, 'region' => $region, 'expiresIn' => 600]);
