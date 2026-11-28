<?php
declare(strict_types=1);
// Keeps the server session alive while the official is actively reading.
require __DIR__ . '/../_boot.php';
api_boot();
require_post_json_csrf();
Auth::requireAuth();
json_out(['ok' => true]);
