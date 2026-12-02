<?php
/**
 * POST -> {token, region, expiresIn}. Issues a short-lived Azure Speech authorization token
 * (valid 10 minutes) so the phone can talk to Azure directly. The subscription key stays here.
 */
require __DIR__ . '/_lib.php';
[$cfg] = kl_begin('POST');
kl_guard_limit($cfg);
if ($cfg['azure']['key'] === '') kl_fail(503, 'provider_unavailable', 'Azure Speech is not configured');
if (!kl_rate('token', 30, 600)) kl_fail(429, 'too_many_requests');
$region = preg_replace('/[^a-z0-9]/', '', strtolower($cfg['azure']['region']));
$url = $cfg['azure']['token_url'] ?? "https://{$region}.api.cognitive.microsoft.com/sts/v1.0/issueToken";
[$status, $out, $err] = kl_curl($url, ['Ocp-Apim-Subscription-Key: ' . $cfg['azure']['key'], 'Content-Length: 0'], '', 10);
if ($status !== 200 || $out === '') kl_fail(502, 'provider_unavailable', 'Azure refused the key (HTTP ' . $status . ') ' . $err);
kl_json(['token' => $out, 'region' => $region, 'expiresIn' => 600]);
