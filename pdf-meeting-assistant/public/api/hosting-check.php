<?php
declare(strict_types=1);
/**
 * GET /api/hosting-check.php — v2.0: what this hosting offers, for planning v2.1 sync.
 * Signed-in users only. Reports configuration facts only (no secrets, no file names, no paths beyond
 * "inside / outside the public folder"). Disk figures are what PHP can see; the cPanel quota may be lower.
 */
require __DIR__ . '/../_boot.php';
api_boot();
Auth::requireAuth();
session_write_close();

$ext = static fn (string $e): bool => extension_loaded($e);
$ini = static fn (string $k): string => (string) ini_get($k);
$bytes = static function (string $v): int {
    $v = trim($v);
    $n = (int) $v;
    return match (strtolower(substr($v, -1))) { 'g' => $n << 30, 'm' => $n << 20, 'k' => $n << 10, default => $n };
};
$store = storage_dir();
$pub = realpath(__DIR__ . '/..') ?: '';
$storeReal = realpath($store) ?: $store;
$free = @disk_free_space($storeReal);
$total = @disk_total_space($storeReal);
$disabled = array_filter(array_map('trim', explode(',', $ini('disable_functions'))));

// v3.1: SQLite (the sync index) — driver present, version, and a real round trip in a throw-away database inside
// this app's own storage folder (created and deleted here; nothing else on the account is touched).
$sqlite = ['pdo_sqlite' => class_exists('PDO') && in_array('sqlite', PDO::getAvailableDrivers(), true), 'version' => null, 'wal' => null, 'write_read' => null, 'error' => null];
if ($sqlite['pdo_sqlite'] && is_writable($storeReal)) {
    $tmp = $storeReal . DIRECTORY_SEPARATOR . 'hostcheck-' . bin2hex(random_bytes(6)) . '.sqlite';
    try {
        $db = new PDO('sqlite:' . $tmp, null, null, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
        $sqlite['version'] = (string) $db->query('select sqlite_version()')->fetchColumn();
        $sqlite['wal'] = strtolower((string) $db->query('PRAGMA journal_mode=WAL')->fetchColumn()) === 'wal';
        $db->exec('create table t (k text primary key, v blob)');
        $blob = random_bytes(65536);
        $st = $db->prepare('insert into t values (?, ?)'); $st->bindValue(1, 'a'); $st->bindValue(2, $blob, PDO::PARAM_LOB); $st->execute();
        $sqlite['write_read'] = hash_equals($blob, (string) $db->query("select v from t where k = 'a'")->fetchColumn());
        $db = null;
    } catch (Throwable $e) { $sqlite['error'] = substr(get_class($e), 0, 40); }
    foreach (['', '-wal', '-shm', '-journal'] as $sfx) { if (is_file($tmp . $sfx)) @unlink($tmp . $sfx); }
}
// this app's own files only (the inode limit itself is shown only in cPanel); bounded so the check stays quick
$own = 0; $ownBytes = 0; $capped = false;
try {
    $it = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($storeReal, FilesystemIterator::SKIP_DOTS));
    foreach ($it as $f) { if (++$own > 200000) { $capped = true; break; } $ownBytes += (int) $f->getSize(); }
} catch (Throwable $e) { $own = null; }
// v3.2: PHP's opcache JIT. In the test laboratory PHP 8.2 with JIT switched on crashed while streaming AI answers
// (a resumed generator); shared hosting normally has JIT off. Reported only — nothing is changed.
$opc = function_exists('opcache_get_status') ? @opcache_get_status(false) : false;
$jitMode = strtolower(trim($ini('opcache.jit')));
$opcache = [
    'enabled' => is_array($opc) ? !empty($opc['opcache_enabled']) : (extension_loaded('Zend OPcache') && (bool) $ini('opcache.enable')),
    'jit' => is_array($opc) && isset($opc['jit']['on']) ? (bool) $opc['jit']['on']
        : (extension_loaded('Zend OPcache') && (bool) $ini('opcache.enable') && $bytes($ini('opcache.jit_buffer_size')) > 0 && !in_array($jitMode, ['', '0', 'off', 'disable'], true)),
];
$limitsB = ['upload' => $bytes($ini('upload_max_filesize')), 'post' => $bytes($ini('post_max_size'))];
$ready = [
    'sync_index' => $sqlite['pdo_sqlite'] && $sqlite['write_read'] === true,
    'pieces_fit' => ($limitsB['post'] ?: PHP_INT_MAX) >= (1 << 20),   // sync shrinks its pieces to fit post_max_size (smallest 512 KB + base64)
    'storage_private' => $pub !== '' && !str_starts_with($storeReal, $pub . DIRECTORY_SEPARATOR) && is_writable($storeReal),
    'php_ok' => version_compare(PHP_VERSION, '8.2', '>='),
    'crypto_ok' => extension_loaded('sodium') || extension_loaded('openssl'),
];

json_out([
    'php' => PHP_VERSION,
    'server' => preg_replace('/\/[\d.]+.*/', '', (string) ($_SERVER['SERVER_SOFTWARE'] ?? '')),
    'https' => !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off' || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https'),
    'extensions' => [
        'pdo_mysql' => $ext('pdo_mysql'), 'mysqli' => $ext('mysqli'), 'sodium' => $ext('sodium'), 'openssl' => $ext('openssl'),
        'gmp' => $ext('gmp'), 'bcmath' => $ext('bcmath'), 'curl' => $ext('curl'), 'fileinfo' => $ext('fileinfo'), 'zip' => $ext('zip'),
        'mbstring' => $ext('mbstring'), 'intl' => $ext('intl'), 'gd' => $ext('gd'), 'imagick' => $ext('imagick'),
    ],
    'argon2id' => defined('PASSWORD_ARGON2ID'),
    'limits' => [
        'upload_max_filesize' => $bytes($ini('upload_max_filesize')),
        'post_max_size' => $bytes($ini('post_max_size')),
        'memory_limit' => $ini('memory_limit') === '-1' ? -1 : $bytes($ini('memory_limit')),
        'max_execution_time' => (int) $ini('max_execution_time'),
        'max_input_time' => (int) $ini('max_input_time'),
        'max_file_uploads' => (int) $ini('max_file_uploads'),
    ],
    'disk' => ['free_bytes' => $free === false ? null : (int) $free, 'total_bytes' => $total === false ? null : (int) $total, 'note' => 'what PHP sees; the cPanel quota can be lower'],
    'storage' => [
        'writable' => is_writable($storeReal),
        'outside_public_folder' => $pub !== '' && !str_starts_with($storeReal, $pub . DIRECTORY_SEPARATOR),
    ],
    'sqlite' => $sqlite,
    'opcache' => $opcache,
    'app_files' => ['count' => $own, 'bytes' => $ownBytes, 'capped' => $capped],
    'ready' => $ready,
    'open_basedir' => $ini('open_basedir') !== '',
    'functions_disabled' => array_values(array_intersect($disabled, ['exec', 'shell_exec', 'proc_open', 'popen', 'curl_exec', 'set_time_limit'])),
    'not_visible_from_php' => ['cPanel disk quota', 'inode (file-count) limit', 'number of MySQL databases allowed', 'cron jobs', 'backup schedule', 'cPanel two-factor login'],
    'checked_at' => gmdate('c'),
]);
