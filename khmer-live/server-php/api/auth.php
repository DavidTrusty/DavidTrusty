<?php
/** POST {code} -> {token}. Exchanges the access code typed once on the phone for a signed device token. */
require __DIR__ . '/_lib.php';
$cfg = kl_config();
kl_guard_https($cfg);
kl_method('POST');
// only wrong codes count: at most 8 wrong guesses per 5 minutes from one address
if (!kl_rate('auth', 8, 300, false)) kl_fail(429, 'too_many_attempts');
$code = trim((string) (kl_body(1024)['code'] ?? ''));
$name = null;
foreach ($cfg['access_codes'] as $c => $n) {
    if (strlen((string) $c) >= 6 && hash_equals((string) $c, $code)) $name = (string) $n;
}
if ($name === null && kl_dev_open($cfg) && $code === '000000') $name = 'dev';
if ($name === null) { kl_rate('auth', 8, 300); kl_fail(401, 'unauthorized'); }
kl_json(['token' => kl_sign($cfg, ['c' => $code, 'n' => $name, 'exp' => time() + (int) $cfg['token_days'] * 86400]), 'simulated' => kl_simulated($cfg)]);
