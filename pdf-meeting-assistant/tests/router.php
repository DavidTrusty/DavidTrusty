<?php
// TEST-ONLY router for `php -S` (Apache uses .htaccess in production).
$uri = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
$root = dirname(__DIR__) . '/public';
if ($uri === '/' || $uri === '') { require $root . '/index.php'; return true; }
if (preg_match('#^/(app|storage)/#', $uri)) { http_response_code(403); return true; }
// v3.5 Claude connector: the same rewrites as public/.htaccess
$cc = [
    '#^/mcp/?$#' => ['/api/mcp.php', []],
    '#^/\.well-known/oauth-protected-resource(/mcp)?/?$#' => ['/api/oauth.php', ['op' => 'prm']],
    '#^/\.well-known/(oauth-authorization-server|openid-configuration)(/.*)?$#' => ['/api/oauth.php', ['op' => 'asm']],
    '#^/oauth/(register|token|revoke)/?$#' => ['/api/oauth.php', ['op' => null]],
    '#^/oauth/authorize/?$#' => ['/oauth-authorize.php', []],
];
foreach ($cc as $re => [$target, $q]) {
    if (preg_match($re, $uri, $m)) {
        if (array_key_exists('op', $q)) { $_GET['op'] = $q['op'] ?? $m[1]; }
        chdir(dirname($root . $target));
        $_SERVER['SCRIPT_FILENAME'] = $root . $target;
        require $root . $target;
        return true;
    }
}
$file = realpath($root . $uri);
if ($file && str_starts_with($file, $root) && is_file($file)) {
    if (str_ends_with($file, '.php')) { chdir(dirname($file)); require $file; return true; }
    if (str_ends_with($file, '.webmanifest')) { header('Content-Type: application/manifest+json'); readfile($file); return true; }
    if (str_ends_with($file, '.js')) { header('Content-Type: text/javascript'); readfile($file); return true; }
    return false;
}
http_response_code(404);
return true;
