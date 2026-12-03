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
    'open_basedir' => $ini('open_basedir') !== '',
    'functions_disabled' => array_values(array_intersect($disabled, ['exec', 'shell_exec', 'proc_open', 'popen', 'curl_exec', 'set_time_limit'])),
    'not_visible_from_php' => ['cPanel disk quota', 'inode (file-count) limit', 'number of MySQL databases allowed', 'cron jobs', 'backup schedule', 'cPanel two-factor login'],
    'checked_at' => gmdate('c'),
]);
