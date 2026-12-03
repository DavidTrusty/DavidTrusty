<?php
declare(strict_types=1);
/**
 * POST /api/verify-password.php — confirms the app password for a signed-in user
 * (before the device creates its encrypted document store). Same brute-force
 * protection as the login; does not change the session.
 */
require __DIR__ . '/../_boot.php';
api_boot();

$data = require_post_json_csrf();
Auth::requireAuth();
$password = (string) ($data['password'] ?? '');
if ($password === '' || strlen($password) > 1024) {
    json_out(['error' => 'invalid'], 400);
}
$r = Auth::verifyPassword($password);   // never clears earlier failures
if (!$r['ok']) {
    json_out($r, $r['error'] === 'locked' ? 429 : 401);
}
json_out(['ok' => true]);
