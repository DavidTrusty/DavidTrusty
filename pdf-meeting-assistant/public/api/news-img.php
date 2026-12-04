<?php
declare(strict_types=1);
/**
 * GET /api/news-img.php?id=<40 hex>&s=t|f — v3.4.1 a news photograph from this server's cache (see NewsImages.php).
 * Signed-in users only. The id is a hash; only files written by NewsImages (re-encoded JPEG, or checked JPEG/PNG/WebP)
 * are served, with their checked type, nosniff and a CSP that forbids running anything. The browser never fetches a
 * picture from a news site, so the reader's address is not shared with publishers.
 */
require __DIR__ . '/../_boot.php';
require_once APP_DIR . '/lib/News.php';

api_boot();
Auth::requireAuth();
session_write_close();

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'GET') {
    json_out(['error' => 'method'], 405);
}
$f = NewsImages::file((string) ($_GET['id'] ?? ''), ($_GET['s'] ?? 'f') === 't' ? 't' : 'f');
if (!$f) {
    json_out(['error' => 'not_found'], 404);
}
[$path, $mime] = $f;
header_remove('Pragma');
header('Content-Type: ' . $mime);
header('X-Content-Type-Options: nosniff');
header("Content-Security-Policy: default-src 'none'; sandbox; frame-ancestors 'none'");
header('Content-Disposition: inline; filename="news.' . substr($mime, 6) . '"');
header('Cache-Control: private, max-age=604800, immutable');   // a given id never changes
header('Content-Length: ' . (string) filesize($path));
readfile($path);
