<?php
/** POST {code} -> {token}. Exchanges the access code typed once on the phone for a signed device token. */
require __DIR__ . '/_lib.php';
$cfg = kl_config();
kl_guard_https($cfg);
kl_method('POST');
// only wrong codes count: at most 8 wrong guesses per 5 minutes from one address
if (!kl_rate('auth', 8, 300, false)) kl_fail(429, 'too_many_attempts');
$req = kl_body(1024);
$code = trim((string) ($req['code'] ?? ''));
$name = null;
foreach ($cfg['access_codes'] as $c => $n) {
    if (strlen((string) $c) >= 6 && hash_equals((string) $c, $code)) $name = (string) $n;
}
if ($name === null && kl_dev_open($cfg) && $code === '000000') $name = 'dev';
if ($name === null) { kl_rate('auth', 8, 300); kl_fail(401, 'unauthorized'); }
$payload = ['c' => $code, 'n' => $name, 'exp' => time() + (int) $cfg['token_days'] * 86400];
// optional database (3.0): the person's account is created on first login and this phone is
// registered as a device that can be renamed or revoked. Without a database, or if it is down,
// the token is issued exactly as before (no device id).
if (kl_db_enabled($cfg)) {
    try {
        $db = kl_db($cfg);
        if (kl_db_version($cfg, $db) >= KL_DB_SCHEMA) {
            $acc = kl_account_for_code($cfg, $db, $code, $name);
            $payload['d'] = kl_device_register($cfg, $db, $acc, kl_clean_label($req['device'] ?? ''), kl_agent_summary((string) ($_SERVER['HTTP_USER_AGENT'] ?? '')));
        }
    } catch (Throwable $e) { error_log('khmer-live database: ' . $e->getMessage()); }
}
kl_json(['token' => kl_sign($cfg, $payload), 'simulated' => kl_simulated($cfg), 'device' => $payload['d'] ?? null]);
