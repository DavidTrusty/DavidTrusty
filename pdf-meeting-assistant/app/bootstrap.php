<?php
declare(strict_types=1);

/**
 * Shared bootstrap: configuration, security headers, session, helpers.
 * Included by every PHP entry point in public/.
 */

const APP_VERSION = '3.4.1';
define('APP_DIR', __DIR__);

ini_set('display_errors', '0');
ini_set('log_errors', '1');
error_reporting(E_ALL);

require_once APP_DIR . '/lib/Store.php';
require_once APP_DIR . '/lib/Auth.php';
require_once APP_DIR . '/lib/SecLog.php';
require_once APP_DIR . '/lib/Limits.php';

function app_config(): array
{
    static $cfg = null;
    if ($cfg !== null) {
        return $cfg;
    }
    $file = APP_DIR . '/config.php';
    if (!is_file($file)) {
        $cfg = (require APP_DIR . '/config.sample.php');
        $cfg['_missing'] = true;
    } else {
        $cfg = (require $file);
        $cfg['_missing'] = false;
    }
    $sample = (require APP_DIR . '/config.sample.php');
    $cfg = array_replace($sample, $cfg);
    // Test hooks (only honoured when APP_ENV=test is set in the server env).
    if (getenv('APP_ENV') === 'test' && getenv('APP_TEST_CONFIG')) {
        $over = json_decode((string) getenv('APP_TEST_CONFIG'), true);
        if (is_array($over)) {
            $cfg = array_replace($cfg, $over);
        }
        // v3.4 tests: a suite may add settings for its lane through <storage_dir>/test-config.json (test servers only)
        $tf = rtrim((string) ($cfg['storage_dir'] ?? ''), '/') . '/test-config.json';
        if (is_file($tf)) {
            $more = json_decode((string) file_get_contents($tf), true);
            if (is_array($more)) {
                unset($more['storage_dir']);
                $cfg = array_replace($cfg, $more);
            }
        }
    }
    return $cfg;
}

function app_api_key(): string
{
    $k = (string) (app_config()['anthropic_api_key'] ?? '');
    if ($k === '') {
        $k = (string) (getenv('ANTHROPIC_API_KEY') ?: '');
    }
    return $k;
}

function storage_dir(): string
{
    $dir = rtrim((string) app_config()['storage_dir'], '/');
    if (!is_dir($dir)) {
        @mkdir($dir, 0700, true);
    }
    return $dir;
}

function is_https(): bool
{
    if (!empty($_SERVER['HTTPS']) && strtolower((string) $_SERVER['HTTPS']) !== 'off') {
        return true;
    }
    if ((string) ($_SERVER['SERVER_PORT'] ?? '') === '443') {
        return true;
    }
    if (app_config()['trust_proxy_headers']) {
        $p = strtolower((string) ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? ''));
        if ($p === 'https') {
            return true;
        }
    }
    return false;
}

function client_ip(): string
{
    if (app_config()['trust_proxy_headers'] && !empty($_SERVER['HTTP_X_FORWARDED_FOR'])) {
        $parts = explode(',', (string) $_SERVER['HTTP_X_FORWARDED_FOR']);
        return trim($parts[0]);
    }
    return (string) ($_SERVER['REMOTE_ADDR'] ?? '0.0.0.0');
}

function https_allowed_or_exit(bool $api): void
{
    if (!app_config()['force_https'] || is_https()) {
        return;
    }
    $host = (string) ($_SERVER['HTTP_HOST'] ?? '');
    if (!$api && $host !== '' && preg_match('/^[A-Za-z0-9.\-:]+$/', $host)) {
        header('Location: https://' . $host . ($_SERVER['REQUEST_URI'] ?? '/'), true, 301);
        exit;
    }
    json_out(['error' => 'https_required'], 403);
}

function send_security_headers(bool $html = false): void
{
    header_remove('X-Powered-By');
    header('X-Content-Type-Options: nosniff');
    header('X-Frame-Options: DENY');
    header('Referrer-Policy: no-referrer');
    header('Cross-Origin-Opener-Policy: same-origin');
    header('Cross-Origin-Resource-Policy: same-origin');
    // camera=(self): the built-in document scanner (v1.4) may use the camera on this site only — never in frames from other sites.
    // microphone: forbidden unless the owner switched on meeting recording (config 'allow_recording'), then this site only
    $mic = !empty(app_config()['allow_recording']) ? '(self)' : '()';
    header('Permissions-Policy: camera=(self), microphone=' . $mic . ', geolocation=(), payment=(), usb=(), interest-cohort=()');
    header('Cache-Control: no-store, max-age=0');
    header('Pragma: no-cache');
    if (is_https()) {
        header('Strict-Transport-Security: max-age=31536000');
    }
    if ($html) {
        // style-src 'unsafe-inline' is needed to render Word documents faithfully (document styles and
        // inline formatting); scripts stay restricted to this site. Google hosts are added only when the
        // optional Google Drive import is configured.
        $g = (string) (app_config()['google_client_id'] ?? '') !== '';
        $gs = $g ? ' https://apis.google.com https://accounts.google.com' : '';
        $gc = $g ? ' https://www.googleapis.com https://accounts.google.com https://oauth2.googleapis.com https://content.googleapis.com' : '';
        $gf = $g ? " frame-src https://docs.google.com https://accounts.google.com https://content.googleapis.com;" : '';
        $gi = $g ? ' https://*.googleusercontent.com https://ssl.gstatic.com https://www.gstatic.com' : '';
        header("Content-Security-Policy: default-src 'self'; script-src 'self'$gs; style-src 'self' 'unsafe-inline'" . ($g ? ' https://accounts.google.com' : '') . "; img-src 'self' data: blob:$gi; font-src 'self' data: blob:; connect-src 'self'$gc; media-src 'self' blob:; worker-src 'self' blob:; manifest-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none';$gf");
    } else {
        header("Content-Security-Policy: default-src 'none'; frame-ancestors 'none'");
    }
}

function json_out(array $data, int $status = 200): never
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function start_secure_session(): void
{
    if (session_status() === PHP_SESSION_ACTIVE) {
        return;
    }
    ini_set('session.use_strict_mode', '1');
    ini_set('session.use_only_cookies', '1');
    ini_set('session.use_trans_sid', '0');
    ini_set('session.cookie_httponly', '1');
    ini_set('session.sid_length', '48');
    ini_set('session.sid_bits_per_character', '6');
    ini_set('session.gc_maxlifetime', (string) (((int) app_config()['session_max_hours']) * 3600));
    // Keep session files in our private storage (not the shared /tmp on shared hosting).
    $sessDir = storage_dir() . '/sessions';
    if (!is_dir($sessDir)) {
        @mkdir($sessDir, 0700, true);
    }
    if (is_dir($sessDir) && is_writable($sessDir)) {
        session_save_path($sessDir);
        ini_set('session.gc_probability', '1');
        ini_set('session.gc_divisor', '50');
    }
    session_name(is_https() ? '__Host-mas' : 'mas');
    session_set_cookie_params([
        'lifetime' => 0,
        'path' => '/',
        'secure' => is_https(),
        'httponly' => true,
        'samesite' => 'Strict',
    ]);
    session_start();
}

function csrf_token(): string
{
    if (empty($_SESSION['csrf'])) {
        $_SESSION['csrf'] = bin2hex(random_bytes(32));
    }
    return (string) $_SESSION['csrf'];
}

/** Reject cross-site requests: same Origin + valid CSRF header + JSON POST. */
function require_post_json_csrf(): array
{
    if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
        json_out(['error' => 'method_not_allowed'], 405);
    }
    $origin = (string) ($_SERVER['HTTP_ORIGIN'] ?? '');
    $host = (string) ($_SERVER['HTTP_HOST'] ?? '');
    if ($origin !== '') {
        $oHost = parse_url($origin, PHP_URL_HOST) . (parse_url($origin, PHP_URL_PORT) ? ':' . parse_url($origin, PHP_URL_PORT) : '');
        if (strcasecmp($oHost, $host) !== 0) {
            json_out(['error' => 'bad_origin'], 403);
        }
    }
    $sent = (string) ($_SERVER['HTTP_X_CSRF_TOKEN'] ?? '');
    if ($sent === '' || empty($_SESSION['csrf']) || !hash_equals((string) $_SESSION['csrf'], $sent)) {
        json_out(['error' => 'bad_csrf'], 403);
    }
    $ctype = (string) ($_SERVER['CONTENT_TYPE'] ?? '');
    if (stripos($ctype, 'application/json') !== 0) {
        json_out(['error' => 'bad_content_type'], 415);
    }
    $max = 6 * 1024 * 1024;
    $len = (int) ($_SERVER['CONTENT_LENGTH'] ?? 0);
    if ($len > $max) {
        json_out(['error' => 'too_large'], 413);
    }
    $raw = file_get_contents('php://input', false, null, 0, $max + 1);
    if ($raw === false || strlen($raw) > $max) {
        json_out(['error' => 'too_large'], 413);
    }
    $data = json_decode($raw, true);
    if (!is_array($data)) {
        json_out(['error' => 'bad_json'], 400);
    }
    return $data;
}

/** Common preamble for API endpoints. */
function api_boot(): void
{
    send_security_headers(false);
    https_allowed_or_exit(true);
    start_secure_session();
}
