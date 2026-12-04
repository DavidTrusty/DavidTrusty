<?php
declare(strict_types=1);
/**
 * POST /api/security.php {a: history|revoke|revoke-others, …} — v3.1 sign-in and access history.
 * Needs the signed-in session (same-origin, CSRF, JSON). Signing out every other session also needs the password.
 * Returns only what SecLog stores: times, event types, shortened addresses, browser names — never content.
 */
require __DIR__ . '/../_boot.php';
api_boot();

$data = require_post_json_csrf();
Auth::requireAuth();
$a = (string) ($data['a'] ?? '');
$sid = (string) ($_SESSION['sid'] ?? '');

switch ($a) {
    case 'history':
        json_out(['ok' => true, 'events' => SecLog::recent(150), 'sessions' => SecLog::sessions($sid), 'since' => SecLog::sinceLastLogin()]);
    case 'revoke':
        $id = (string) ($data['id'] ?? '');
        if (!preg_match('/^[0-9a-f]{16}$/', $id)) {
            json_out(['error' => 'bad_id'], 400);
        }
        $n = SecLog::revoke($sid, $id);
        if ($n) {
            SecLog::add('session_revoked');
        }
        json_out(['ok' => $n > 0]);
    case 'revoke-others':
        $p = (string) ($data['password'] ?? '');
        if ($p === '' || strlen($p) > 1024) {
            json_out(['error' => 'invalid'], 400);
        }
        $r = Auth::verifyPassword($p);
        if (!$r['ok']) {
            json_out($r, $r['error'] === 'locked' ? 429 : 401);
        }
        json_out(['ok' => true, 'count' => Auth::revokeOthers()]);
}
json_out(['error' => 'unknown_action'], 400);
