<?php
/**
 * Khmer Live — shared backend helpers. No database: a few small JSON files in ../data.
 * Nothing here stores audio or translated text.
 */
declare(strict_types=1);

error_reporting(E_ALL);
ini_set('display_errors', '0');
ini_set('zlib.output_compression', '0');
header('X-Content-Type-Options: nosniff');
header('Cache-Control: no-store');
header('Referrer-Policy: no-referrer');

const KL_VERSION = 1;

function kl_root(): string { return dirname(__DIR__); }
function kl_data(): string { return getenv('KHMERLIVE_DATA') ?: kl_root() . '/data'; }

function kl_config(): array {
    static $cfg = null;
    if ($cfg !== null) return $cfg;
    $defaults = [
        'access_codes' => [], 'token_days' => 180, 'require_https' => true,
        'stt' => 'demo', 'tts' => 'demo',
        'azure' => ['key' => '', 'region' => 'southeastasia', 'voice_female' => 'km-KH-SreymomNeural', 'voice_male' => 'km-KH-PisethNeural'],
        'llm' => [], 'whisper' => ['base_url' => '', 'api_key' => '', 'model' => ''],
        'glossary' => '', 'spell_numbers' => true,
        'limits' => ['daily_usd' => 2.0, 'monthly_usd' => 20.0, 'daily_minutes' => 0],
        'prices' => ['stt_per_hour_usd' => 1.0, 'tts_per_million_chars_usd' => 15.0, 'llm_input_per_mtok_usd' => 0.1, 'llm_output_per_mtok_usd' => 0.5],
    ];
    $file = getenv('KHMERLIVE_CONFIG') ?: kl_root() . '/config.php';
    $user = is_file($file) ? (require $file) : [];
    if (!is_array($user)) $user = [];
    $cfg = $defaults;
    foreach ($user as $k => $v) {
        $cfg[$k] = (is_array($v) && isset($defaults[$k]) && is_array($defaults[$k]) && !array_is_list($defaults[$k]) && $k !== 'access_codes')
            ? array_merge($defaults[$k], $v) : $v;
    }
    $cfg['_configured'] = is_file($file);
    // an engine without its key falls back to the simulated one, so a half-filled config never breaks the app
    if ($cfg['stt'] === 'azure' && $cfg['azure']['key'] === '') $cfg['stt'] = 'demo';
    if ($cfg['tts'] === 'azure' && $cfg['azure']['key'] === '') $cfg['tts'] = 'demo';
    if ($cfg['stt'] === 'whisper' && ($cfg['whisper']['base_url'] === '' || $cfg['whisper']['model'] === '')) $cfg['stt'] = 'demo';
    $cfg['llm'] = array_values(array_filter($cfg['llm'], fn($p) => is_array($p) && !empty($p['base_url']) && !empty($p['model'])));
    return $cfg;
}

/** True when any stage is simulated: the result is then NOT a real translation and the app says so. */
function kl_simulated(array $cfg): bool {
    return $cfg['stt'] === 'demo' || $cfg['tts'] === 'demo' || count($cfg['llm']) === 0;
}

function kl_json(mixed $body, int $status = 200): never {
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($body, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function kl_fail(int $status, string $code, string $message = ''): never {
    kl_json(['error' => $code, 'message' => $message], $status);
}

function kl_method(string $method): void {
    if (($_SERVER['REQUEST_METHOD'] ?? '') !== $method) { header('Allow: ' . $method); kl_fail(405, 'method_not_allowed'); }
}

function kl_is_https(): bool {
    if (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') return true;
    if (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https') return true;
    return false;
}

function kl_guard_https(array $cfg): void {
    $host = $_SERVER['SERVER_NAME'] ?? '';
    $local = in_array($host, ['localhost', '127.0.0.1', '::1'], true);
    if ($cfg['require_https'] && !$local && !kl_is_https()) kl_fail(403, 'https_required');
}

function kl_body(int $max = 65536): array {
    $raw = file_get_contents('php://input', false, null, 0, $max + 1);
    if ($raw === false || strlen($raw) > $max) kl_fail(413, 'too_large');
    $j = json_decode($raw, true);
    if (!is_array($j)) kl_fail(400, 'bad_request', 'JSON body expected');
    return $j;
}

// ---- storage (JSON files with locking) ----------------------------------------------------------

function kl_store(string $name, callable $fn): mixed {
    $dir = kl_data();
    if (!is_dir($dir)) @mkdir($dir, 0700, true);
    $fh = @fopen($dir . '/' . $name . '.json', 'c+');
    if (!$fh) kl_fail(500, 'storage', 'The "data" folder is not writable');
    flock($fh, LOCK_EX);
    $raw = stream_get_contents($fh);
    $data = $raw ? (json_decode($raw, true) ?: []) : [];
    $result = $fn($data);
    ftruncate($fh, 0); rewind($fh);
    fwrite($fh, json_encode($data));
    fflush($fh); flock($fh, LOCK_UN); fclose($fh);
    return $result;
}

// ---- device tokens: base64url(JSON) . '.' . HMAC-SHA256 ------------------------------------------

function kl_b64(string $s): string { return rtrim(strtr(base64_encode($s), '+/', '-_'), '='); }
function kl_unb64(string $s): string { return (string) base64_decode(strtr($s, '-_', '+/'), true); }

function kl_secret(array $cfg): string {
    if (!empty($cfg['token_secret']) && strlen($cfg['token_secret']) >= 32) return $cfg['token_secret'];
    // generated once on first use and kept in the protected data folder
    return kl_store('secret', function (array &$d) {
        if (empty($d['s'])) $d['s'] = bin2hex(random_bytes(32));
        return $d['s'];
    });
}

function kl_sign(array $cfg, array $payload): string {
    $body = kl_b64(json_encode($payload));
    return $body . '.' . kl_b64(hash_hmac('sha256', $body, kl_secret($cfg), true));
}

function kl_verify(array $cfg, string $token): ?array {
    $parts = explode('.', $token);
    if (count($parts) !== 2) return null;
    $mac = kl_b64(hash_hmac('sha256', $parts[0], kl_secret($cfg), true));
    if (!hash_equals($mac, $parts[1])) return null;
    $p = json_decode(kl_unb64($parts[0]), true);
    if (!is_array($p) || ($p['exp'] ?? 0) < time()) return null;
    // a code removed from config.php stops working immediately
    if (!isset($cfg['access_codes'][$p['c'] ?? '']) && !kl_dev_open($cfg)) return null;
    return $p;
}

/** Local development only: with no codes configured and not on the internet, code 000000 works. */
function kl_dev_open(array $cfg): bool {
    $host = $_SERVER['SERVER_NAME'] ?? '';
    return count($cfg['access_codes']) === 0 && in_array($host, ['localhost', '127.0.0.1', '::1'], true);
}

function kl_auth(array $cfg): array {
    $h = $_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '';
    // some shared hosts strip the Authorization header: the app also sends X-KL-Token
    $tok = preg_match('/^Bearer\s+(\S+)$/i', $h, $m) ? $m[1] : ($_SERVER['HTTP_X_KL_TOKEN'] ?? '');
    $p = $tok !== '' ? kl_verify($cfg, $tok) : null;
    if (!$p) kl_fail(401, 'unauthorized');
    return $p;
}

function kl_client_ip(): string { return $_SERVER['REMOTE_ADDR'] ?? '0.0.0.0'; }

/**
 * Sliding-window limiter per client address. Returns false when there were already $max events in
 * the window. With $record = false it only checks (used to count failed logins only).
 */
function kl_rate(string $bucket, int $max, int $windowSeconds, bool $record = true): bool {
    $key = $bucket . ':' . substr(hash('sha256', kl_client_ip()), 0, 16);
    return kl_store('rate', function (array &$d) use ($key, $max, $windowSeconds, $record) {
        $now = time();
        foreach ($d as $k => $times) {
            $d[$k] = array_values(array_filter($times, fn($t) => $t > $now - 3600));
            if (!$d[$k]) unset($d[$k]);
        }
        $recent = array_filter($d[$key] ?? [], fn($t) => $t > $now - $windowSeconds);
        if (count($recent) >= $max) return false;
        if ($record) $d[$key][] = $now;
        return true;
    });
}

// ---- usage and limits ------------------------------------------------------------------------------

function kl_cost(array $c, array $cfg): float {
    $p = $cfg['prices'];
    return ($c['sttSeconds'] ?? 0) / 3600 * $p['stt_per_hour_usd']
        + ($c['ttsChars'] ?? 0) / 1e6 * $p['tts_per_million_chars_usd']
        + ($c['llmIn'] ?? 0) / 1e6 * $p['llm_input_per_mtok_usd']
        + ($c['llmOut'] ?? 0) / 1e6 * $p['llm_output_per_mtok_usd'];
}

/** Add to today's counters and return the updated status. Simulated use is never counted. */
function kl_usage_add(array $cfg, array $delta): array {
    $sim = kl_simulated($cfg);
    return kl_store('usage', function (array &$d) use ($cfg, $delta, $sim) {
        $day = gmdate('Y-m-d');
        $d[$day] ??= ['sttSeconds' => 0, 'ttsChars' => 0, 'llmIn' => 0, 'llmOut' => 0];
        if (!$sim) foreach ($delta as $k => $v) if (isset($d[$day][$k])) $d[$day][$k] += max(0, $v);
        // keep 13 months
        foreach (array_keys($d) as $k) if ($k < gmdate('Y-m-d', time() - 400 * 86400)) unset($d[$k]);
        $month = substr($day, 0, 7);
        $monthUsd = 0.0;
        foreach ($d as $k => $c) if (str_starts_with($k, $month)) $monthUsd += kl_cost($c, $cfg);
        $dayUsd = kl_cost($d[$day], $cfg);
        $minutes = $d[$day]['sttSeconds'] / 60;
        $lim = $cfg['limits'];
        $blocked = null;
        if ($lim['daily_usd'] > 0 && $dayUsd >= $lim['daily_usd']) $blocked = 'daily spending limit reached';
        elseif ($lim['monthly_usd'] > 0 && $monthUsd >= $lim['monthly_usd']) $blocked = 'monthly spending limit reached';
        elseif ($lim['daily_minutes'] > 0 && $minutes >= $lim['daily_minutes']) $blocked = 'daily listening time reached';
        return [
            'dayUsd' => round($dayUsd, 4), 'monthUsd' => round($monthUsd, 4), 'dayMinutes' => round($minutes, 1),
            'dayLimitUsd' => (float) $lim['daily_usd'], 'blocked' => $blocked,
        ];
    });
}

function kl_guard_limit(array $cfg): array {
    $u = kl_usage_add($cfg, []);
    if ($u['blocked']) kl_fail(402, 'limit_reached', $u['blocked']);
    return $u;
}

/** Start of every authenticated endpoint. */
function kl_begin(string $method): array {
    $cfg = kl_config();
    kl_guard_https($cfg);
    kl_method($method);
    $who = kl_auth($cfg);
    return [$cfg, $who];
}

function kl_curl(string $url, array $headers, ?string $body, int $timeout = 20): array {
    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true, CURLOPT_HTTPHEADER => $headers, CURLOPT_TIMEOUT => $timeout,
        CURLOPT_CONNECTTIMEOUT => 6, CURLOPT_POST => true, CURLOPT_POSTFIELDS => $body ?? '',
    ]);
    $out = curl_exec($ch);
    $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    $err = curl_error($ch);
    curl_close($ch);
    return [$status, $out === false ? '' : (string) $out, $err];
}
