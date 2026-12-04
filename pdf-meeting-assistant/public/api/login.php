<?php
declare(strict_types=1);
require __DIR__ . '/../_boot.php';
api_boot();

$data = require_post_json_csrf();
$password = (string) ($data['password'] ?? '');
if ($password === '' || strlen($password) > 1024) {
    json_out(['error' => 'invalid'], 400);
}
$otp = isset($data['otp']) ? substr((string) $data['otp'], 0, 20) : null;   // v2.1 two-step sign-in
$r = Auth::login($password, true, $otp);
if (!$r['ok']) {
    json_out($r, $r['error'] === 'locked' ? 429 : ($r['error'] === 'otp_required' ? 403 : 401));
}
json_out(['ok' => true, 'csrf' => csrf_token(), 'security' => SecLog::sinceLastLogin()]);
