<?php
declare(strict_types=1);
/**
 * POST /api/sync.php {a: <action>, …} — v2.1 encrypted sync (see app/lib/Sync.php).
 * Every action needs the signed-in session (same-origin, CSRF, JSON). Actions that read or change the
 * library also need X-Sync-Device: <device token> of a device that has not been removed.
 * The server only ever receives and returns ciphertext; nothing here is logged.
 */
require __DIR__ . '/../_boot.php';
require_once APP_DIR . '/lib/Sync.php';
api_boot();

$data = require_post_json_csrf();
Auth::requireAuth();
if (!Sync::configOn()) {
    json_out(['error' => 'sync_off'], 403);
}
if (!Sync::available()) {
    json_out(['error' => 'sync_unavailable'], 503);
}
// a generous per-session limit (sync is chatty, but a runaway loop must not hammer the host)
$now = time();
$win = $_SESSION['sync_rl'] ?? ['t' => $now, 'n' => 0];
if ($now - (int) $win['t'] >= 60) {
    $win = ['t' => $now, 'n' => 0];
}
$win['n']++;
$_SESSION['sync_rl'] = $win;
if ($win['n'] > 1500) {   // v3.5: room for a one-time migration of hundreds of documents (revision checks use ~30/min)
    json_out(['error' => 'rate_sync', 'retry_after' => 60 - ($now - (int) $win['t'])], 429);
}
session_write_close();   // sync requests may run in parallel; do not hold the session lock

$a = (string) ($data['a'] ?? '');
$id = static fn (string $k, int $min = 16, int $max = 64): string => (is_string($data[$k] ?? null) && Sync::validId($data[$k], $min, $max)) ? $data[$k] : json_out(['error' => 'bad_' . $k], 400);
$b64 = static function (string $k, int $max) use ($data): string {
    $v = $data[$k] ?? null;
    if (!is_string($v) || strlen($v) > (int) ceil($max * 4 / 3) + 8) {
        json_out(['error' => 'bad_' . $k], 400);
    }
    $raw = base64_decode($v, true);
    if ($raw === false) {
        json_out(['error' => 'bad_' . $k], 400);
    }
    return $raw;
};
$label = static fn (): string => mb_substr(trim((string) ($data['label'] ?? '')), 0, 60) ?: 'device';
$small = static fn (string $k, int $max = 4096): string => (is_string($data[$k] ?? null) && strlen($data[$k]) <= $max && preg_match('/^[A-Za-z0-9_\-+\/=.:]*$/', $data[$k])) ? $data[$k] : json_out(['error' => 'bad_' . $k], 400);

try {
    // ---- actions with the session only (no device yet)
    switch ($a) {
        case 'info':
            $tok = (string) ($_SERVER['HTTP_X_SYNC_DEVICE'] ?? '');
            $dev = $tok !== '' ? Sync::device($tok) : null;
            json_out(Sync::info() + ['device' => $dev ? ['id' => $dev['id'], 'label' => $dev['label']] : null, 'deviceRevoked' => $tok !== '' && !$dev]);
        case 'setup':
            $env = is_array($data['envelopes'] ?? null) ? $data['envelopes'] : [];
            $r = Sync::setup($small('auth', 100), array_map(static fn ($v) => is_string($v) ? $v : '', $env), $label());
            if (!isset($r['error'])) {
                SecLog::add('device_added', ['label' => $label()]);
            }
            json_out($r, isset($r['error']) ? 409 : 200);
        case 'register':
            $r = Sync::register($small('auth', 100), $label());
            if (!isset($r['error'])) {
                SecLog::add('device_added', ['label' => $label()]);
            }
            json_out($r, isset($r['error']) ? 403 : 200);
        case 'envelopes':
            json_out(['ok' => true, 'envelopes' => Sync::envelopes()]);
        case 'pair-start':
            $r = Sync::pairStart($small('pub', 400));
            json_out($r, isset($r['error']) ? 429 : 200);
        case 'pair-poll':
            $r = Sync::pairPoll($id('code', 8, 8), $small('pub', 400));
            json_out($r, isset($r['error']) ? 404 : 200);
        case 'pair-cancel':
            Sync::pairCancel($id('code', 8, 8));
            json_out(['ok' => true]);
    }

    // ---- v3.5 revision check (other devices ask every few seconds): the smallest possible answer
    if ($a === 'head') {
        $dev = Sync::device((string) ($_SERVER['HTTP_X_SYNC_DEVICE'] ?? ''), true);
        if (!$dev) {
            json_out(['error' => 'device_revoked'], 401);
        }
        json_out(['ok' => true, 'head' => Sync::head()]);
    }

    // ---- everything else needs a device that is still allowed
    $dev = Sync::device((string) ($_SERVER['HTTP_X_SYNC_DEVICE'] ?? ''));
    if (!$dev) {
        json_out(['error' => 'device_revoked'], 401);
    }
    switch ($a) {
        case 'devices':
            json_out(['ok' => true, 'devices' => Sync::devices(), 'me' => $dev['id']]);
        case 'revoke':
            $ok = Sync::revoke($id('id'));
            if ($ok) {
                SecLog::add('device_removed');
            }
            json_out(['ok' => $ok]);
        case 'relabel':
            Sync::relabel($id('id'), $label());
            json_out(['ok' => true]);
        case 'rotate-begin':
            $r = Sync::rotateBegin($small('auth', 100), $dev['id']);
            json_out($r, isset($r['error']) ? 403 : 200);
        case 'rotate-commit':
            $env = is_array($data['envelopes'] ?? null) ? $data['envelopes'] : [];
            $r = Sync::rotateCommit($small('auth', 100), $small('newAuth', 100), array_map(static fn ($v) => is_string($v) ? $v : '', $env), $dev['id']);
            if (!isset($r['error'])) {
                SecLog::add('key_changed');
            }
            json_out($r, isset($r['error']) ? 403 : 200);
        case 'envelope-put':
            $kind = (string) ($data['kind'] ?? '');
            Sync::putEnvelope($kind, $small('data'));
            json_out(['ok' => true]);
        case 'changes':
            json_out(['ok' => true] + Sync::changes(max(0, (int) ($data['since'] ?? 0)), min(1000, max(1, (int) ($data['limit'] ?? 500)))));
        case 'get':
            $oids = array_slice(is_array($data['oids'] ?? null) ? $data['oids'] : [], 0, 50);
            $out = [];
            $budget = 5 << 20;    // keep each answer below ~5 MB
            foreach ($oids as $oid) {
                if (!is_string($oid) || !Sync::validId($oid)) {
                    continue;
                }
                $r = Sync::get($oid, isset($data['ver']) && count($oids) === 1 ? (int) $data['ver'] : null);
                if ($r) {
                    $budget -= strlen($r['data']);
                    if ($budget < 0 && $out) {
                        break;
                    }
                    $out[] = $r;
                }
            }
            json_out(['ok' => true, 'records' => $out]);
        case 'history':
            json_out(['ok' => true, 'versions' => Sync::history($id('oid'))]);
        case 'put':
            $refs = is_array($data['refs'] ?? null) ? array_slice($data['refs'], 0, 5000) : [];
            $r = Sync::put($id('oid'), max(0, (int) ($data['base'] ?? 0)), $b64('data', 4 << 20), $refs, $dev['id']);
            if (($r['error'] ?? '') === 'conflict') {
                json_out($r + ['current' => Sync::get($data['oid'])], 409);
            }
            json_out($r, isset($r['error']) ? ($r['error'] === 'quota' ? 507 : 400) : 200);
        case 'delete':
            $r = Sync::delete($id('oid'), max(0, (int) ($data['base'] ?? 0)), $dev['id']);
            json_out($r, isset($r['error']) ? 409 : 200);
        case 'restore':
            $r = Sync::restore($id('oid'), $dev['id']);
            json_out($r, isset($r['error']) ? 404 : 200);
        case 'bin':
            json_out(['ok' => true, 'items' => Sync::bin()]);
        case 'has':
            json_out(['ok' => true, 'have' => Sync::has(array_slice(is_array($data['pids'] ?? null) ? $data['pids'] : [], 0, 2000))]);
        case 'piece-put':
            $r = Sync::putPiece($id('pid'), $b64('data', Sync::pieceMax() + 4096), $small('sha', 64));
            json_out($r, isset($r['error']) ? ($r['error'] === 'quota' ? 507 : 400) : 200);
        case 'piece-get':
            $d = Sync::getPiece($id('pid'));
            if ($d === null) {
                json_out(['error' => 'missing'], 404);
            }
            json_out(['ok' => true, 'data' => base64_encode($d)]);
        case 'pair-lookup':
            $r = Sync::pairLookup($id('code', 8, 8));
            json_out($r, isset($r['error']) ? (($r['error'] === 'too_many') ? 429 : 404) : 200);
        case 'pair-answer':
            $r = Sync::pairAnswer($id('code', 8, 8), $small('pub', 400));
            json_out($r, isset($r['error']) ? 404 : 200);
        case 'pair-send':
            $r = Sync::pairSend($id('code', 8, 8), $small('box', 2000));
            json_out($r, isset($r['error']) ? 404 : 200);
    }
    json_out(['error' => 'unknown_action'], 400);
} catch (InvalidArgumentException $e) {
    json_out(['error' => $e->getMessage()], 400);
} catch (Throwable $e) {
    error_log('sync: ' . get_class($e));   // never the request data
    json_out(['error' => 'server'], 500);
}
