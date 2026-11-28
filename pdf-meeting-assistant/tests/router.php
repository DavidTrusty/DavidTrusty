<?php
// TEST-ONLY router for `php -S` (Apache uses .htaccess in production).
$uri = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
$root = dirname(__DIR__) . '/public';
if ($uri === '/' || $uri === '') { require $root . '/index.php'; return true; }
if (preg_match('#^/(app|storage)/#', $uri)) { http_response_code(403); return true; }
$file = realpath($root . $uri);
if ($file && str_starts_with($file, $root) && is_file($file)) {
    if (str_ends_with($file, '.php')) { chdir(dirname($file)); require $file; return true; }
    if (str_ends_with($file, '.webmanifest')) { header('Content-Type: application/manifest+json'); readfile($file); return true; }
    if (str_ends_with($file, '.js')) { header('Content-Type: text/javascript'); readfile($file); return true; }
    return false;
}
http_response_code(404);
return true;
