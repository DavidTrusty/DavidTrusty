<?php
declare(strict_types=1);
// Locates the private app/ folder. Recommended layout keeps app/ OUTSIDE the
// public web folder (next to it). A fallback inside public/ is supported but
// protected only by .htaccess.
if (realpath((string) ($_SERVER['SCRIPT_FILENAME'] ?? '')) === __FILE__) {
    http_response_code(404);
    exit;
}
foreach ([__DIR__ . '/../app', __DIR__ . '/app'] as $candidate) {
    if (is_file($candidate . '/bootstrap.php')) {
        require_once $candidate . '/bootstrap.php';
        return;
    }
}
http_response_code(500);
header('Content-Type: text/plain; charset=utf-8');
echo "Configuration error: app folder not found.";
exit;
