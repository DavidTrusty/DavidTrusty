<?php
declare(strict_types=1);
require __DIR__ . '/../_boot.php';
api_boot();

require_post_json_csrf();
Auth::logout();
json_out(['ok' => true]);
