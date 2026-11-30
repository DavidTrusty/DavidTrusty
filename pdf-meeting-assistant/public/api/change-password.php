<?php
declare(strict_types=1);
/**
 * POST /api/change-password.php {current, new} — change the app password.
 * Requires a signed-in session AND the current password. Only the new hash is
 * stored (argon2id / bcrypt); other sessions are signed out.
 */
require __DIR__ . '/../_boot.php';
api_boot();

$data = require_post_json_csrf();
Auth::requireAuth();
$current = (string) ($data['current'] ?? '');
$new = (string) ($data['new'] ?? '');
if ($current === '' || strlen($current) > 1024 || $new === '') {
    json_out(['error' => 'invalid'], 400);
}
$r = Auth::changePassword($current, $new);
if (!$r['ok']) {
    $status = match ($r['error']) { 'locked' => 429, 'password_too_short' => 400, default => 401 };
    json_out($r, $status);
}
json_out(['ok' => true, 'csrf' => csrf_token()]);
