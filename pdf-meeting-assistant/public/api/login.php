<?php
declare(strict_types=1);
require __DIR__ . '/../_boot.php';
api_boot();

$data = require_post_json_csrf();
$password = (string) ($data['password'] ?? '');
if ($password === '' || strlen($password) > 1024) {
    json_out(['error' => 'invalid'], 400);
}
$r = Auth::login($password);
if (!$r['ok']) {
    json_out($r, $r['error'] === 'locked' ? 429 : 401);
}
json_out(['ok' => true, 'csrf' => csrf_token()]);
