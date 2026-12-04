<?php
declare(strict_types=1);
/**
 * POST /api/totp.php {a: status|start|confirm|disable|renew, …} — v2.1 two-step sign-in (see app/lib/Totp.php).
 * Needs the signed-in session (same-origin, CSRF, JSON). Turning on, off and new backup codes need the password;
 * off and new backup codes also need a current code. Nothing here is logged.
 */
require __DIR__ . '/../_boot.php';
require_once APP_DIR . '/lib/Totp.php';
api_boot();

$data = require_post_json_csrf();
Auth::requireAuth();
$a = (string) ($data['a'] ?? '');
$pw = static function () use ($data): void {
    $p = (string) ($data['password'] ?? '');
    if ($p === '' || strlen($p) > 1024) {
        json_out(['error' => 'invalid'], 400);
    }
    $r = Auth::verifyPassword($p);        // same lock-out as signing in; a right password never clears failures
    if (!$r['ok']) {
        json_out($r, $r['error'] === 'locked' ? 429 : 401);
    }
};
$code = static fn (): string => substr(trim((string) ($data['code'] ?? '')), 0, 20);

switch ($a) {
    case 'status':
        json_out(['ok' => true, 'enabled' => Totp::enabled(), 'backupLeft' => Totp::backupLeft()]);
    case 'start':
        if (Totp::enabled()) {
            json_out(['error' => 'already_on'], 409);
        }
        $secret = Totp::newSecret();
        $_SESSION['totp_pending'] = ['secret' => $secret, 't' => time()];
        json_out(['ok' => true, 'secret' => trim(chunk_split($secret, 4, ' ')), 'uri' => Totp::uri($secret)]);
    case 'confirm':
        $pend = $_SESSION['totp_pending'] ?? null;
        if (!$pend || time() - (int) $pend['t'] > 900) {
            json_out(['error' => 'expired'], 400);
        }
        $pw();
        $step = Totp::verify((string) $pend['secret'], $code());
        if ($step === null) {
            SecLog::add('otp_fail');
            Auth::countFailure();
            json_out(['error' => 'otp_invalid'], 400);
        }
        unset($_SESSION['totp_pending']);
        SecLog::add('totp_on');
        json_out(['ok' => true, 'backupCodes' => Totp::enable((string) $pend['secret'], $step)]);
    case 'disable':
    case 'renew':
        if (!Totp::enabled()) {
            json_out(['error' => 'not_on'], 409);
        }
        $pw();
        if (Totp::check($code()) === null) {
            SecLog::add('otp_fail');
            Auth::countFailure();             // guessing codes is limited exactly like guessing passwords
            json_out(['error' => 'otp_invalid'], 400);
        }
        if ($a === 'disable') {
            Totp::disable();
            SecLog::add('totp_off');
            json_out(['ok' => true]);
        }
        SecLog::add('totp_renewed');
        json_out(['ok' => true, 'backupCodes' => Totp::renewBackup()]);
}
json_out(['error' => 'unknown_action'], 400);
