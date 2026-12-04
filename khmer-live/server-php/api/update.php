<?php
/**
 * Public update information (no token, no database).
 *
 * GET ?platform=android -> the owner-maintained updates/android.json, checked and returned with a
 *     relative apkUrl resolved against this server (relative to the updates/ folder).
 *     Fields: platform, versionCode, versionName, apkUrl, sha256, size, certSha256, minSdk,
 *             notesKm, notesEn, published
 * GET ?platform=web     -> {platform:'web', version, versionName, builtAt} from version.json,
 *     which tools/build-pwa.mjs writes into the package.
 * 404 {error:'no_update'} when the file does not exist.
 */
require __DIR__ . '/_lib.php';
$cfg = kl_config();
kl_guard_https($cfg);
kl_method('GET');
if (!kl_rate('update', 120, 60)) kl_fail(429, 'too_many_requests');

$platform = (string) ($_GET['platform'] ?? '');
if (!in_array($platform, ['android', 'web'], true)) kl_fail(400, 'bad_request', 'platform must be android or web');

/** https://host/folder/ of this installation (the folder that contains api/). */
function kl_base_url(): string {
    $scheme = kl_is_https() ? 'https' : 'http';
    $host = (string) ($_SERVER['HTTP_HOST'] ?? $_SERVER['SERVER_NAME'] ?? 'localhost');
    if (!preg_match('/^[A-Za-z0-9.\-]+(:\d{1,5})?$|^\[[0-9a-fA-F:]+\](:\d{1,5})?$/', $host)) $host = (string) ($_SERVER['SERVER_NAME'] ?? 'localhost');
    $dir = rtrim(str_replace('\\', '/', dirname((string) ($_SERVER['SCRIPT_NAME'] ?? '/api/update.php'), 2)), '/');
    return $scheme . '://' . $host . $dir . '/';
}

$json = function (string $file): ?array {
    if (!is_file($file)) return null;
    $j = json_decode((string) file_get_contents($file), true);
    if (!is_array($j)) kl_fail(500, 'bad_manifest', 'The update file is not valid JSON');
    return $j;
};

if ($platform === 'web') {
    $v = $json(getenv('KHMERLIVE_VERSION_FILE') ?: kl_root() . '/version.json');
    if (!$v) kl_fail(404, 'no_update');
    header('Cache-Control: public, max-age=60');
    kl_json(['platform' => 'web', 'version' => (string) ($v['version'] ?? ''), 'versionName' => (string) ($v['versionName'] ?? ''), 'builtAt' => (string) ($v['builtAt'] ?? '')]);
}

$m = $json((getenv('KHMERLIVE_UPDATES') ?: kl_root() . '/updates') . '/android.json');
if (!$m) kl_fail(404, 'no_update');

$str = fn(string $k, int $max = 2000) => mb_substr(is_string($m[$k] ?? null) ? $m[$k] : '', 0, $max);
$int = fn(string $k) => is_int($m[$k] ?? null) ? $m[$k] : 0;
$hex = fn(string $k) => preg_match('/^[0-9a-f]{64}$/', strtolower(str_replace(':', '', $str($k, 200)))) ? strtolower(str_replace(':', '', $str($k, 200))) : '';

$apk = $str('apkUrl', 500);
if (preg_match('#^https://#i', $apk)) $url = $apk;
elseif ($apk !== '' && !preg_match('#^[a-z][a-z0-9+.\-]*:|^//|\.\.|\\\\#i', $apk)) $url = kl_base_url() . (str_starts_with($apk, '/') ? ltrim($apk, '/') : 'updates/' . $apk);
else kl_fail(500, 'bad_manifest', 'apkUrl must be https:// or a file name in the updates folder');

$out = [
    'platform' => 'android',
    'versionCode' => $int('versionCode'),
    'versionName' => $str('versionName', 40),
    'apkUrl' => $url,
    'sha256' => $hex('sha256'),
    'size' => $int('size'),
    'certSha256' => $hex('certSha256'),
    'minSdk' => $int('minSdk'),
    'notesKm' => $str('notesKm'),
    'notesEn' => $str('notesEn'),
    'published' => $str('published', 40),
];
if ($out['versionCode'] < 1 || $out['sha256'] === '') kl_fail(500, 'bad_manifest', 'versionCode and sha256 are required');
header('Cache-Control: public, max-age=300');
kl_json($out);
